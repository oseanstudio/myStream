// The sync engine: the headless half of the plugin. It ties the pure core (locate → read → compute)
// to the real world — reading the exporter's `punktfunk-library.json`, embedding cover art, and the
// host reconcile PUT — and drives it on start, on an interval poll, on export-file changes (debounced),
// and on demand from the UI/CLI. Fully functional from a hand-written `config.json` alone.

import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import type { Punktfunk } from "@punktfunk/host";
import { buildArtwork } from "../art.js";
import type { Config } from "../config.js";
import type { ExportedGame } from "../export-schema.js";
import { deleteProvider, reconcileProvider } from "../host.js";
import { type Logger, makeLogger } from "../log.js";
import { ingestDir } from "../paths.js";
import {
	ExportError,
	type Location,
	locateExport,
	readExport,
} from "../playnite.js";
import {
	type Cache,
	loadCache,
	loadConfig,
	saveCache,
	statePaths,
} from "../state.js";
import type { ProviderEntryInput } from "../wire.js";
import { computeEntries, type SyncReport } from "./reconcile.js";

export interface EngineDeps {
	pf: Punktfunk;
	platform?: NodeJS.Platform;
	log?: Logger;
}

export interface EngineStatus {
	platform: NodeJS.Platform;
	/** Where the export is (or why it wasn't found) — drives the console's "connected?" banner. */
	location: Location;
	/** Last read error (schema/corruption), if any. */
	exportError?: string;
	lastSync?: Cache["lastSync"];
	lastReport?: SyncReport;
	paths: ReturnType<typeof statePaths>;
	syncing: boolean;
}

/** A stable fingerprint of (export bytes + the config knobs that affect output). Lets an unchanged
 *  re-read skip the expensive art-embed + PUT entirely. */
const fingerprint = (bytes: Buffer, config: Config): string =>
	createHash("sha256")
		.update(bytes)
		.update(
			JSON.stringify({
				filter: config.filter,
				art: config.art,
				devEntry: config.devEntry,
				platform: process.platform,
			}),
		)
		.digest("hex");

/** A synthetic entry proving the reconcile round-trip end-to-end (dev flag / acceptance). */
const devEntry = (platform: NodeJS.Platform): ProviderEntryInput => ({
	external_id: "00000000-0000-0000-0000-000000000000",
	title: "Playnite (dev entry)",
	launch: {
		kind: "command",
		value: platform === "win32" ? "cmd /c echo hi" : "echo hi",
	},
});

export class Engine {
	private readonly pf: Punktfunk;
	private readonly platform: NodeJS.Platform;
	private readonly log: Logger;
	private cache: Cache;

	private syncing = false;
	private pending = false;
	private lastReport?: SyncReport;
	private lastLocation: Location = {
		dir: null,
		candidates: [],
		file: null,
		mtime: null,
	};
	private lastError?: string;
	private pollTimer?: ReturnType<typeof setInterval>;
	private debounceTimer?: ReturnType<typeof setTimeout>;
	private watchers: fs.FSWatcher[] = [];
	private readonly listeners = new Set<(status: EngineStatus) => void>();

	constructor(deps: EngineDeps) {
		this.pf = deps.pf;
		this.platform = deps.platform ?? process.platform;
		this.log = deps.log ?? makeLogger();
		this.cache = loadCache();
	}

	// ---------------------------------------------------------------- lifecycle

	async start(): Promise<void> {
		await this.sync("startup");
		this.schedulePoll();
		this.setupWatchers();
	}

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

	/** Watch the exporter's `ExtensionsData` tree so a library change reconciles within seconds. */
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
		const loc = locateExport(config);

		const targets = new Set<string>();
		// Always watch the ingest inbox when present — the de-privileged runner's source, so an
		// exporter drop reconciles within seconds even when `loc.dir` resolved elsewhere (or nowhere).
		const inbox = ingestDir();
		if (fs.existsSync(inbox)) targets.add(inbox);
		// Plus the located Playnite dir: prefer its ExtensionsData (where the file lives), else the
		// dir itself so we notice the export appearing (same-user/SYSTEM runner, or Linux).
		if (loc.dir) {
			const extData = path.join(loc.dir, "ExtensionsData");
			targets.add(fs.existsSync(extData) ? extData : loc.dir);
		}

		for (const target of targets) {
			try {
				this.watchers.push(
					fs.watch(target, { recursive: true }, () => this.debouncedSync()),
				);
			} catch {
				try {
					this.watchers.push(fs.watch(target, () => this.debouncedSync()));
				} catch {
					this.log(`watch: cannot watch ${target} (poll only)`);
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

	// ---------------------------------------------------------------- compute

	/** Locate + read + compute WITHOUT embedding art or touching the host (the UI preview). */
	computeDry(): { location: Location; report?: SyncReport; error?: string } {
		const config = loadConfig();
		const location = locateExport(config);
		if (!location.file) {
			return { location, error: "no exporter output found yet" };
		}
		try {
			const exp = readExport(location.file);
			const { report } = computeEntries({
				exp,
				config,
				platform: this.platform,
				artFor: () => undefined, // preview: skip the (heavy) art embed
			});
			return { location, report };
		} catch (e) {
			return { location, error: String(e) };
		}
	}

	// ---------------------------------------------------------------- sync

	/** The guarded reconcile: coalesces concurrent triggers, skips the read/embed/PUT when nothing changed. */
	async sync(reason: string): Promise<SyncReport | undefined> {
		if (this.syncing) {
			this.pending = true;
			return undefined;
		}
		this.syncing = true;
		this.notify();
		try {
			const config = loadConfig();
			const location = locateExport(config);
			this.lastLocation = location;
			if (!location.file) {
				this.lastError = `no exporter output under ${location.dir ?? "any Playnite data dir"} — is the Punktfunk Sync extension installed in Playnite?`;
				this.log(`sync (${reason}): ${this.lastError}`);
				return undefined;
			}

			const bytes = fs.readFileSync(location.file);
			const fp = fingerprint(bytes, config);
			if (this.cache.lastSync?.fingerprint === fp) {
				this.lastError = undefined;
				this.log(
					`sync (${reason}): no changes (${this.cache.lastSync.count} title(s))`,
				);
				return this.lastReport;
			}

			const exp = readExport(location.file);
			const { entries, report } = computeEntries({
				exp,
				config,
				platform: this.platform,
				artFor: (g: ExportedGame) => buildArtwork(g, config.art),
			});
			const finalEntries = config.devEntry
				? [...entries, devEntry(this.platform)]
				: entries;

			await reconcileProvider(this.pf, finalEntries);
			this.cache.lastSync = {
				fingerprint: fp,
				count: finalEntries.length,
				at: Date.now(),
			};
			saveCache(this.cache);
			this.lastReport = report;
			this.lastError = undefined;
			this.log(
				`sync (${reason}): reconciled ${finalEntries.length} title(s) (${report.skipped.length} skipped)`,
			);
			this.logReport(report);
			return report;
		} catch (e) {
			this.lastError = e instanceof ExportError ? e.message : String(e);
			this.log(`sync (${reason}) failed: ${this.lastError}`);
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

	private logReport(report: SyncReport): void {
		const bySource = Object.entries(report.perSource)
			.sort((a, b) => b[1] - a[1])
			.map(([s, n]) => `${s}:${n}`)
			.join(" ");
		if (bySource) this.log(`  sources — ${bySource}`);
		for (const w of report.warnings.slice(0, 5)) this.log(`  ${w}`);
	}

	/** Reconfigure timers/watchers after a config change (e.g. the UI saved new filters). */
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

	status(): EngineStatus {
		return {
			platform: this.platform,
			location: this.lastLocation,
			exportError: this.lastError,
			lastSync: this.cache.lastSync,
			lastReport: this.lastReport,
			paths: statePaths(),
			syncing: this.syncing,
		};
	}
}
