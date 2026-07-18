// The sync engine orchestrator (design §3/§8): the headless half of the plugin. It ties the pure core
// (scanner → titles → reconcile) to the real world — filesystem scans, emulator detection, box-art
// warming, and the host reconcile PUT — and drives it on start, on an interval poll, on filesystem
// changes (debounced), and on demand from the UI/CLI. Fully functional from a hand-written
// `config.json` alone; the UI just edits the same config and pokes the same `sync()`.

import { createHash } from "node:crypto";
import * as fs from "node:fs";
import type { Punktfunk } from "@punktfunk/host";
import { selectArtProvider, warmArt } from "../art/provider.js";
import type { Config } from "../config.js";
import {
	type DetectEnv,
	type DetectedEmulator,
	detectAll,
	realDetectEnv,
	resolveEmulators,
} from "../emulators.js";
import { deleteProvider, reconcileProvider } from "../host.js";
import { type Logger, makeLogger } from "../log.js";
import { resolvePlatforms } from "../platforms.js";
import { currentOs, type Os } from "../quote.js";
import {
	type Cache,
	loadCache,
	loadConfig,
	saveCache,
	statePaths,
} from "../state.js";
import {
	computeDesired,
	type DesiredResult,
	enumerateTitles,
	type SyncReport,
} from "./reconcile.js";
import {
	type RomCandidate,
	realScanFs,
	type ScanFs,
	scanRoot,
} from "./scanner.js";

export interface EngineDeps {
	pf: Punktfunk;
	os?: Os;
	scanFs?: ScanFs;
	detectEnv?: DetectEnv;
	log?: Logger;
}

export interface EngineStatus {
	rootsConfigured: number;
	os: Os;
	artProvider: string | null;
	lastSync?: Cache["lastSync"];
	lastReport?: SyncReport;
	detected?: { at: number; emulators: DetectedEmulator[] };
	paths: ReturnType<typeof statePaths>;
	syncing: boolean;
}

/** A stable content fingerprint of the desired entries — lets an unchanged rescan skip the PUT. */
const fingerprint = (entries: unknown): string =>
	createHash("sha256").update(JSON.stringify(entries)).digest("hex");

/** A synthetic entry proving the reconcile round-trip end-to-end (M0 dev flag / acceptance). */
const devEntry = (os: Os) => ({
	external_id: "__dev__/hello",
	title: "ROM Manager (dev entry)",
	launch: {
		kind: "command" as const,
		value: os === "windows" ? "cmd /c echo hi" : "echo hi",
	},
});

export class Engine {
	private readonly pf: Punktfunk;
	private readonly os: Os;
	private readonly scanFs: ScanFs;
	private readonly detectEnv: DetectEnv;
	private readonly log: Logger;
	private cache: Cache;

	private syncing = false;
	private pending = false;
	private lastReport?: SyncReport;
	private pollTimer?: ReturnType<typeof setInterval>;
	private debounceTimer?: ReturnType<typeof setTimeout>;
	private watchers: fs.FSWatcher[] = [];
	private readonly listeners = new Set<(status: EngineStatus) => void>();

	constructor(deps: EngineDeps) {
		this.pf = deps.pf;
		this.os = deps.os ?? currentOs();
		this.scanFs = deps.scanFs ?? realScanFs;
		this.detectEnv = deps.detectEnv ?? realDetectEnv();
		this.log = deps.log ?? makeLogger();
		this.cache = loadCache();
	}

	// ---------------------------------------------------------------- lifecycle

	/** Initial sync, then wire the interval poll and (best-effort) filesystem watchers. */
	async start(): Promise<void> {
		await this.sync("startup");
		this.schedulePoll();
		this.setupWatchers();
	}

	/** Tear down timers and watchers (called from the plugin's shutdown finalizer). */
	stop(): void {
		if (this.pollTimer) clearInterval(this.pollTimer);
		if (this.debounceTimer) clearTimeout(this.debounceTimer);
		for (const w of this.watchers) {
			try {
				w.close();
			} catch {
				// already closed
			}
		}
		this.watchers = [];
	}

	private schedulePoll(): void {
		const config = loadConfig();
		const ms = Math.max(1, config.sync.pollMinutes) * 60_000;
		if (this.pollTimer) clearInterval(this.pollTimer);
		this.pollTimer = setInterval(() => void this.sync("poll"), ms);
		(this.pollTimer as { unref?: () => void }).unref?.();
	}

	private setupWatchers(): void {
		for (const w of this.watchers) {
			try {
				w.close();
			} catch {
				// ignore
			}
		}
		this.watchers = [];
		const config = loadConfig();
		if (!config.sync.watch) return;
		for (const root of config.roots) {
			try {
				// `recursive` is honored on macOS/Windows; on Linux it throws and we watch the top dir
				// only — the interval poll is the real safety net (watchers are unreliable on SMB/NFS).
				const watcher = fs.watch(root.dir, { recursive: true }, () =>
					this.debouncedSync(),
				);
				this.watchers.push(watcher);
			} catch {
				try {
					this.watchers.push(fs.watch(root.dir, () => this.debouncedSync()));
				} catch {
					this.log(`watch: cannot watch ${root.dir} (poll only)`);
				}
			}
		}
	}

	private debouncedSync(): void {
		const config = loadConfig();
		if (this.debounceTimer) clearTimeout(this.debounceTimer);
		this.debounceTimer = setTimeout(
			() => void this.sync("fs-change"),
			config.sync.debounceMs,
		);
		(this.debounceTimer as { unref?: () => void }).unref?.();
	}

	// ---------------------------------------------------------------- scan + detect

	private scanAll(config: Config): RomCandidate[] {
		const platforms = resolvePlatforms(config.platforms);
		const out: RomCandidate[] = [];
		for (const root of config.roots) {
			const platform = platforms.get(root.platform);
			if (!platform) {
				this.log(
					`scan: root ${root.dir} has unknown platform "${root.platform}" — skipped`,
				);
				continue;
			}
			try {
				out.push(...scanRoot(this.scanFs, root.dir, platform, root.excludes));
			} catch (e) {
				this.log(`scan: ${root.dir}: ${e}`);
			}
		}
		return out;
	}

	/** Emulator detection, cached until `force` (re-probed from the UI's "detect" button). */
	detect(config: Config, force: boolean): DetectedEmulator[] {
		if (
			!force &&
			this.cache.detect &&
			this.cache.detect.os === this.os &&
			this.cache.detect.emulators.length >= 0
		) {
			return this.cache.detect.emulators;
		}
		const defs = resolveEmulators(config.emulators);
		const emulators = detectAll(this.detectEnv, defs.values());
		this.cache.detect = { at: Date.now(), os: this.os, emulators };
		saveCache(this.cache);
		return emulators;
	}

	// ---------------------------------------------------------------- compute

	/** Scan + detect + (cached) art → desired entries, WITHOUT touching the host. Used by the UI preview. */
	async computeDry(
		force = true,
	): Promise<DesiredResult & { detected: DetectedEmulator[] }> {
		const config = loadConfig();
		const scan = this.scanAll(config);
		const detected = this.detect(config, force);
		await this.warm(config, scan);
		const result = computeDesired({
			config,
			scan,
			detected,
			art: this.cache.art,
			os: this.os,
		});
		return { ...result, detected };
	}

	/** Warm the art cache for everything the current scan will include (best-effort, provider-agnostic). */
	private async warm(config: Config, scan: RomCandidate[]): Promise<void> {
		const provider = selectArtProvider(config);
		if (!provider) return;
		const { survivors } = enumerateTitles(config, scan);
		const targets = survivors.map((s) => ({
			externalId: s.externalId,
			platform: s.platform,
			parsed: s.parsed,
		}));
		const n = await warmArt(provider, targets, this.cache);
		if (n > 0) {
			saveCache(this.cache);
			this.log(`art: resolved ${n} title(s) via ${provider.id.split(":")[0]}`);
		}
	}

	// ---------------------------------------------------------------- sync

	/** The guarded reconcile: coalesces concurrent triggers, skips the PUT when nothing changed. */
	async sync(reason: string): Promise<SyncReport | undefined> {
		if (this.syncing) {
			this.pending = true;
			return undefined;
		}
		this.syncing = true;
		try {
			const config = loadConfig();
			const scan = this.scanAll(config);
			const detected = this.detect(config, false);
			await this.warm(config, scan);
			const result = computeDesired({
				config,
				scan,
				detected,
				art: this.cache.art,
				os: this.os,
			});

			const entries = config.devEntry
				? [...result.entries, devEntry(this.os)]
				: result.entries;
			const fp = fingerprint(entries);
			if (this.cache.lastSync?.fingerprint !== fp) {
				await reconcileProvider(this.pf, entries);
				this.cache.lastSync = {
					fingerprint: fp,
					count: entries.length,
					at: Date.now(),
				};
				saveCache(this.cache);
				this.log(`sync (${reason}): reconciled ${entries.length} title(s)`);
			} else {
				this.log(`sync (${reason}): no changes (${entries.length} title(s))`);
			}
			this.lastReport = result.report;
			this.logReport(result.report);
			return result.report;
		} catch (e) {
			this.log(`sync (${reason}) failed: ${e}`);
			return undefined;
		} finally {
			this.syncing = false;
			this.notify();
			if (this.pending) {
				this.pending = false;
				queueMicrotask(() => void this.sync("coalesced"));
			}
		}
	}

	/** Subscribe to status changes (the UI's SSE feed). Returns an unsubscribe function. */
	subscribe(cb: (status: EngineStatus) => void): () => void {
		this.listeners.add(cb);
		return () => this.listeners.delete(cb);
	}

	private notify(): void {
		const status = this.status();
		for (const cb of this.listeners) {
			try {
				cb(status);
			} catch {
				// a dead SSE listener must not break sync
			}
		}
	}

	private logReport(report: SyncReport): void {
		if (report.skipped.length > 0) {
			this.log(
				`  ${report.skipped.length} skipped (e.g. ${report.skipped[0]?.title}: ${report.skipped[0]?.reason})`,
			);
		}
		if (report.overWarn) {
			this.log(
				`  WARNING: ${report.included} entries — large library (design scale guard)`,
			);
		}
		for (const w of report.warnings.slice(0, 5)) this.log(`  ${w}`);
	}

	/** Reconfigure timers/watchers after a config change (e.g. the UI saved new roots). */
	async reconfigure(): Promise<void> {
		this.schedulePoll();
		this.setupWatchers();
		await this.sync("config-change");
	}

	/** Remove every entry this provider owns (CLI `uninstall`). */
	async uninstall(): Promise<void> {
		await deleteProvider(this.pf);
		this.cache.lastSync = undefined;
		saveCache(this.cache);
		this.log("uninstalled: provider entries removed");
	}

	// ---------------------------------------------------------------- status

	status(): EngineStatus {
		const config = loadConfig();
		const provider = selectArtProvider(config);
		return {
			rootsConfigured: config.roots.length,
			os: this.os,
			artProvider: provider ? (provider.id.split(":")[0] ?? null) : null,
			lastSync: this.cache.lastSync,
			lastReport: this.lastReport,
			detected: this.cache.detect,
			paths: statePaths(),
			syncing: this.syncing,
		};
	}
}
