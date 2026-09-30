// RomSync — the plugin's engine service: wires the pure domain (scan → detect →
// computeDesired) into the kit's generic SyncEngine (poll/watch/debounce/coalesce/
// fingerprint) and the ProviderClient reconcile. Covers and details come from the host's
// Art & Metadata sources, which match these entries by `ids`. Also owns the EngineStatus assembly the
// API and the SSE feed share, and the side-effect-light preview the Library page uses.

import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as nodePath from "node:path";
import {
	HostClient,
	type LastSync,
	makeSyncEngine,
	ProviderClient,
	requestAccess,
	type SyncEngine,
	unreachable,
} from "@punktfunk/plugin-kit";
import type { ProviderEntry } from "@punktfunk/plugin-kit/wire";
import {
	type BlockedPath,
	type Config,
	type DetectedEmulator,
	type EngineStatus,
	type RomRoot,
	resolveConfig,
	type SyncReport,
} from "@rom-manager/contract";
import { Context, Duration, Effect, Layer, type Scope, Stream } from "effect";
import {
	blockedPaths,
	detectAll,
	type ManagedCopy,
	managedDetected,
	realDetectEnv,
	resolveEmulators,
	wantedDirs,
} from "../domain/emulators.js";
import { resolvePlatforms } from "../domain/platforms.js";
import { currentOs } from "../domain/quote.js";
import { computeDesired } from "../domain/reconcile.js";
import {
	libraryFolders,
	libraryRoots,
	listedOnly,
	platformOfFolder,
} from "../domain/romm/library.js";
import { type RomCandidate, realScanFs, scanRoot } from "../domain/scanner.js";
import { type Cache, RomCache } from "./cache.js";
import { RomConfig } from "./config.js";
import { localIdsOf } from "./prepare.js";
import { hostIdsOf, scanRomm } from "./romm.js";

export const PROVIDER_ID = "rom-manager";

/** How long a detection holds. An emulator installed later, or a grant, shows up without Detect. */
const DETECT_TTL_MS = 15 * 60_000;

export interface RomSyncService {
	readonly engine: SyncEngine<SyncReport>;
	/** Scan + cached detect → desired entries. NO reconcile. */
	readonly preview: Effect.Effect<
		{ entries: ReadonlyArray<ProviderEntry>; report: SyncReport },
		unknown
	>;
	/** Emulator detection (cached for `DETECT_TTL_MS`; `force` re-probes — the Detect button). */
	readonly detect: (
		force: boolean,
	) => Effect.Effect<ReadonlyArray<DetectedEmulator>>;
	/**
	 * Candidate paths that exist but the runner may not read. Never cached: it is a permission
	 * state the operator changes out from under us, and the walk is a few dozen stats.
	 */
	readonly blocked: Effect.Effect<ReadonlyArray<BlockedPath>>;
	/** The host's answer per emulator the library lacks and this plugin asked it to install. */
	readonly requests: Effect.Effect<Record<string, string>>;
	readonly status: Effect.Effect<EngineStatus>;
	/** The SSE feed: a full EngineStatus on every engine transition. */
	readonly statusChanges: Stream.Stream<EngineStatus>;
}

export class RomSync extends Context.Service<RomSync, RomSyncService>()(
	"rom-manager/RomSync",
) {
	// Layer.effect runs `make` in the LAYER's scope (Scope is excluded from R) — the
	// engine's watch/poll loops live exactly as long as the plugin runtime.
	static readonly layer: Layer.Layer<
		RomSync,
		never,
		RomConfig | RomCache | ProviderClient | HostClient
	> = Layer.effect(RomSync)(make());
}

function make(): Effect.Effect<
	RomSyncService,
	never,
	RomConfig | RomCache | ProviderClient | HostClient | Scope.Scope
> {
	return Effect.gen(function* () {
		const cfg = yield* RomConfig;
		const cache = yield* RomCache;
		const provider = yield* ProviderClient;
		const host = yield* HostClient;
		const os = currentOs();
		const detectEnv = realDetectEnv();

		// Pure helpers collect log lines; callers flush them through Effect.log so they
		// go through the runtime's journal-format logger (never console directly).
		const flush = (lines: ReadonlyArray<string>) =>
			Effect.forEach(lines, (l) => Effect.log(l), { discard: true });

		// Each RomM library folder's platform folders, beside the configured roots. The platform
		// of a folder comes from the server's last list (`gc` is RomM's `ngc`), else its name.
		const libraryRootsOf = (config: Config, c: Cache): RomRoot[] => {
			const known = Object.values(c.romm ?? {}).flatMap((s) =>
				s.roms.map((r) => ({
					slug: r.platform_slug,
					folder: r.platform_fs_slug,
				})),
			);
			const subfolders = (dir: string): string[] => {
				try {
					return fs
						.readdirSync(dir, { withFileTypes: true })
						.filter((e) => e.isDirectory() && !e.name.startsWith("."))
						.map((e) => e.name);
				} catch {
					return [];
				}
			};
			return libraryRoots(config, subfolders, platformOfFolder(known));
		};

		const scanAll = (
			config: Config,
			extra: ReadonlyArray<RomRoot>,
			lines: string[],
		): RomCandidate[] => {
			const platforms = resolvePlatforms(config.platforms);
			const out: RomCandidate[] = [];
			for (const root of [...config.roots, ...extra]) {
				const platform = platforms.get(root.platform);
				if (!platform) {
					lines.push(
						`scan: root ${root.dir} has unknown platform "${root.platform}" — skipped`,
					);
					continue;
				}
				try {
					out.push(
						...scanRoot(realScanFs, root.dir, platform, [
							...(root.excludes ?? []),
						]),
					);
				} catch (e) {
					lines.push(`scan: ${root.dir}: ${e}`);
				}
			}
			return out;
		};

		const loadOrDefault = cfg.load.pipe(
			Effect.orElseSucceed(() => resolveConfig({})),
		);

		// A RomM download folder the runner cannot write into. Inside the sandbox an unbound
		// folder is simply missing, which is the same ask.
		const unwritable = (dirs: ReadonlyArray<string>): string[] =>
			[...new Set(dirs)].filter((dir) => {
				try {
					fs.accessSync(dir, fs.constants.W_OK);
					return false;
				} catch {
					return true;
				}
			});

		// Ask only when the unusable set changes; the host owns granting it. `homes` are the
		// folders of the programs the host installed for us, which a launch runs from.
		let askedFor: string | undefined;
		const requestFolders = (config: Config, homes: ReadonlyArray<string>) => {
			const writes = unwritable(
				config.sources
					.filter((s) => s.enabled)
					.map((s) => s.downloadFolder?.trim() ?? "")
					.filter((d) => d !== ""),
			).sort();
			const dirs = unreachable([
				...wantedDirs(detectEnv, config),
				...libraryFolders(config),
				...homes,
			])
				.filter((d) => !writes.includes(d))
				.sort();
			const key = [...dirs, ...writes.map((w) => `${w}+w`)].join("\0");
			if (key === askedFor) return Effect.void;
			if (dirs.length === 0 && writes.length === 0) {
				askedFor = key;
				return Effect.void;
			}
			return requestAccess(
				[...dirs, ...writes.map((path) => ({ path, write: true }))],
				"ROM Manager",
			).pipe(
				Effect.provideService(HostClient, host),
				Effect.tap(() =>
					Effect.sync(() => {
						askedFor = key;
					}),
				),
				Effect.asVoid,
			);
		};

		// Emulators the host installed for us: read fresh, so a copy installed a moment ago
		// launches without waiting out the detection cache.
		const managed: Effect.Effect<ManagedCopy[]> = host
			.request("GET", "/emulators")
			.pipe(
				Effect.map((value) =>
					(Array.isArray(value) ? value : []).flatMap((row) => {
						const r = row as {
							id?: unknown;
							home?: unknown;
							managed?: { exe?: unknown } | null;
						};
						return typeof r.id === "string" &&
							typeof r.managed?.exe === "string"
							? [
									{
										id: r.id,
										exe: r.managed.exe,
										...(typeof r.home === "string" ? { home: r.home } : {}),
									},
								]
							: [];
					}),
				),
				Effect.catch(() => Effect.succeed([] as ManagedCopy[])),
			);

		const detect = (force: boolean) =>
			Effect.gen(function* () {
				const local = yield* detectLocal(force);
				const config = yield* loadOrDefault;
				const fromHost = managedDetected(
					yield* managed,
					resolveEmulators(config.emulators),
					detectEnv,
				);
				const ids = new Set(fromHost.map((d) => d.id));
				return [
					...fromHost,
					...local.filter((d) => !ids.has(d.id)),
				] as ReadonlyArray<DetectedEmulator>;
			});

		const detectLocal = (force: boolean) =>
			Effect.gen(function* () {
				const config = yield* loadOrDefault;
				const cached = (yield* cache.get).detect;
				if (
					!force &&
					cached &&
					cached.os === os &&
					Date.now() - cached.at < DETECT_TTL_MS
				) {
					return cached.emulators;
				}
				const defs = resolveEmulators(config.emulators);
				const emulators = detectAll(detectEnv, defs.values());
				yield* cache
					.update((c) => ({
						...c,
						detect: { at: Date.now(), os, emulators },
					}))
					.pipe(Effect.ignore);
				return emulators as ReadonlyArray<DetectedEmulator>;
			});

		// Permission state, not detection state: re-walked on every ask so a grant the operator
		// just made shows up without a forced re-detect.
		const blocked = Effect.gen(function* () {
			const config = yield* loadOrDefault;
			const defs = resolveEmulators(config.emulators);
			return blockedPaths(
				detectEnv,
				defs.values(),
			) as ReadonlyArray<BlockedPath>;
		});

		// The emulators the library lacks, asked from the host once per set. Its answers stick
		// until the set changes; the operator decides in the console.
		let askedEmulators: string | undefined;
		const requestOutcomes = new Map<string, string>();
		const requestEmulators = (
			emulators: ReadonlyArray<string>,
			cores: ReadonlyArray<string>,
		) => {
			// Outcomes come back in the order asked, emulators then cores, keyed apart here.
			const ids = [...emulators, ...cores.map((c) => `core:${c}`)];
			const key = ids.join("\0");
			if (key === askedEmulators) return Effect.void;
			for (const id of [...requestOutcomes.keys()]) {
				if (!ids.includes(id)) requestOutcomes.delete(id);
			}
			if (ids.length === 0) {
				askedEmulators = key;
				return Effect.void;
			}
			return host
				.request("POST", "/plugin-access/requests", {
					paths: [],
					emulators: [...emulators],
					cores: [...cores],
					reason: "ROM Manager: games in the library need it",
				})
				.pipe(
					Effect.tap((value) =>
						Effect.sync(() => {
							// Outcomes come in the order asked; the host names the folder, not the id.
							const rows = Array.isArray(value) ? value : [];
							ids.forEach((id, i) => {
								const row = rows[i] as { outcome?: unknown } | undefined;
								if (typeof row?.outcome === "string") {
									requestOutcomes.set(id, row.outcome);
								}
							});
							askedEmulators = key;
						}),
					),
					Effect.catch((e) =>
						Effect.logWarning(`emulator install request failed — ${e.message}`),
					),
					Effect.asVoid,
				);
		};

		// What the last compute linked: the apply that follows maps the host's ids through it.
		let links: Record<string, { remote: string; dir: string }> = {};

		const compute = Effect.gen(function* () {
			const config = yield* cfg.load;
			// A Flatpak runs by name; a program the host placed runs from its home, granted.
			const homes = (yield* managed).flatMap((m) =>
				m.home && !m.exe.startsWith("flatpak run ") ? [m.home] : [],
			);
			yield* requestFolders(config, homes);
			const lines: string[] = [];
			const library = libraryRootsOf(config, yield* cache.get);
			const scan = scanAll(config, library, lines);
			const remote = yield* scanRomm(config, cache, undefined, scan);
			yield* flush([...lines, ...remote.lines]);
			const detected = yield* detect(false);
			const result = computeDesired({
				config,
				scan: [...listedOnly(remote.local, library), ...remote.candidates],
				detected: [...detected],
				os,
				skipped: remote.skipped,
			});
			yield* requestEmulators(result.missing, result.missingCores);
			links = result.links;
			yield* cache
				.update((c) => ({ ...c, links: result.links }))
				.pipe(Effect.ignore);
			return { entries: result.entries, report: result.report };
		});

		const engine = yield* makeSyncEngine<
			SyncReport,
			ReadonlyArray<ProviderEntry>,
			HostClient
		>({
			compute: () => compute,
			// The echo is the only place the host's id meets ours; a launch needs it later.
			apply: (entries) =>
				provider.reconcile(PROVIDER_ID, entries).pipe(
					Effect.tap((rows) =>
						cache
							.update((c) => ({
								...c,
								hostIds: hostIdsOf(rows, links),
								localIds: localIdsOf(rows, links),
							}))
							.pipe(Effect.ignore),
					),
					Effect.asVoid,
				),
			// The links ride along: a title that became a copy changes no entry, only whose saves
			// it shares, and the host's ids must be mapped again. The prefix names the id maps'
			// shape; a new one maps every title once more.
			fingerprint: (entries) =>
				createHash("sha256")
					.update(`ids3:${JSON.stringify(entries)}${JSON.stringify(links)}`)
					.digest("hex"),
			lastSync: {
				get: cache.get.pipe(Effect.map((c) => c.lastSync)),
				set: (last: LastSync) =>
					cache.update((c) => ({ ...c, lastSync: last })).pipe(Effect.ignore),
			},
			settings: loadOrDefault.pipe(
				Effect.map((config) => ({
					pollInterval: Duration.minutes(Math.max(1, config.sync.pollMinutes)),
					watch: config.sync.watch,
					debounce: Duration.millis(config.sync.debounceMs),
					watchDirs: config.roots.map((r) => r.dir),
				})),
			),
		});

		const status: Effect.Effect<EngineStatus> = Effect.gen(function* () {
			const config = yield* loadOrDefault;
			const engineStatus = yield* engine.status;
			const c = yield* cache.get;
			return {
				rootsConfigured: config.roots.length,
				os,
				syncing: engineStatus.syncing,
				// Explicit nulls, never undefined — see the trap note in contract/domain.ts.
				lastSync: engineStatus.lastSync ?? null,
				lastReport: engineStatus.lastReport ?? null,
				detectedAt: c.detect?.at ?? null,
				paths: {
					dir: nodePath.dirname(cfg.path),
					config: cfg.path,
					cache: cache.path,
				},
			} satisfies EngineStatus;
		});

		return {
			engine,
			preview: compute,
			detect,
			blocked,
			requests: Effect.sync(() => Object.fromEntries(requestOutcomes)),
			status,
			// A fresh subscriber gets the CURRENT status immediately, then one frame per
			// engine transition — so the console's live view is right the moment it
			// connects, rather than stale until the next sync. Each frame is a full
			// snapshot, so the sliver between the two stages costs nothing.
			statusChanges: Stream.concat(
				Stream.fromEffect(status),
				engine.changes.pipe(Stream.mapEffect(() => status)),
			),
		} satisfies RomSyncService;
	});
}
