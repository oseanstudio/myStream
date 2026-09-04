// RomSync — the plugin's engine service: wires the pure domain (scan → detect → warm →
// computeDesired) into the kit's generic SyncEngine (poll/watch/debounce/coalesce/
// fingerprint) and the ProviderClient reconcile. Also owns the EngineStatus assembly the
// API and the SSE feed share, and the side-effect-light preview the Library page uses.

import * as nodePath from "node:path";
import {
	type LastSync,
	makeSyncEngine,
	type PluginLaunchTarget,
	ProviderClient,
	type SyncEngine,
} from "@punktfunk/plugin-kit";
import type { ProviderEntry } from "@punktfunk/plugin-kit/wire";
import {
	type ArtSearchResult,
	type BlockedPath,
	type Config,
	type DetectedEmulator,
	type EngineStatus,
	resolveConfig,
	type SyncReport,
} from "@rom-manager/contract";
import { Context, Duration, Effect, Layer, type Scope, Stream } from "effect";
import {
	type ArtVerdict,
	artIdentity,
	selectArtProvider,
	warmArt,
} from "../art/provider.js";
import {
	blockedPaths,
	detectAll,
	realDetectEnv,
	resolveEmulators,
} from "../domain/emulators.js";
import { resolvePlatforms } from "../domain/platforms.js";
import { currentOs } from "../domain/quote.js";
import { computeDesired, enumerateTitles } from "../domain/reconcile.js";
import { type RomCandidate, realScanFs, scanRoot } from "../domain/scanner.js";
import {
	LibretroMetaSource,
	type MetaVerdict,
	warmMeta,
} from "../meta/libretro-db.js";
import { RomCache } from "./cache.js";
import { RomConfig } from "./config.js";
import { makeDatFetcher } from "./meta.js";

export const PROVIDER_ID = "rom-manager";

export interface RomSyncService {
	readonly engine: SyncEngine<SyncReport>;
	/** Scan + cached detect + cached art → desired entries. NO warming, NO reconcile. */
	readonly preview: Effect.Effect<
		{ entries: ReadonlyArray<ProviderEntry>; report: SyncReport },
		unknown
	>;
	/** Emulator detection (cached; `force` re-probes — the UI's Detect button). */
	readonly detect: (
		force: boolean,
	) => Effect.Effect<ReadonlyArray<DetectedEmulator>>;
	/**
	 * Candidate paths that exist but the runner may not read. Never cached: it is a permission
	 * state the operator changes out from under us, and the walk is a few dozen stats.
	 */
	readonly blocked: Effect.Effect<ReadonlyArray<BlockedPath>>;
	/** Candidate games for a term — the Library page's cover picker (`POST /api/art/search`). */
	readonly searchArt: (term: string) => Effect.Effect<ArtSearchResult, string>;
	/**
	 * What to run for one of our own entries — the host's `/__launch` ask, wired in `index.ts`.
	 * `null` means "we do not publish that entry", which is what makes a forged library entry inert.
	 */
	readonly resolveLaunch: (
		entry: string,
	) => Effect.Effect<PluginLaunchTarget | null>;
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
		RomConfig | RomCache | ProviderClient
	> = Layer.effect(RomSync)(make());
}

function make(): Effect.Effect<
	RomSyncService,
	never,
	RomConfig | RomCache | ProviderClient | Scope.Scope
> {
	return Effect.gen(function* () {
		const cfg = yield* RomConfig;
		const cache = yield* RomCache;
		const provider = yield* ProviderClient;
		const os = currentOs();
		const detectEnv = realDetectEnv();
		// Metadata dats live beside cache.json, not inside it: they are upstream files with their own
		// refresh cadence, and only the per-title VERDICT belongs in the plugin's cache.
		const metaSource = new LibretroMetaSource(
			makeDatFetcher(
				nodePath.join(nodePath.dirname(cache.path), "libretro-db"),
			),
		);

		// Pure helpers collect log lines; callers flush them through Effect.log so they
		// go through the runtime's journal-format logger (never console directly).
		const flush = (lines: ReadonlyArray<string>) =>
			Effect.forEach(lines, (l) => Effect.log(l), { discard: true });

		const scanAll = (config: Config, lines: string[]): RomCandidate[] => {
			const platforms = resolvePlatforms(config.platforms);
			const out: RomCandidate[] = [];
			for (const root of config.roots) {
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

		const detect = (force: boolean) =>
			Effect.gen(function* () {
				const config = yield* loadOrDefault;
				const cached = (yield* cache.get).detect;
				if (!force && cached && cached.os === os) {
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

		/**
		 * Warm the art AND metadata caches for everything the current scan will include
		 * (best-effort). Both are network lookups keyed by `external_id` that cache definitive
		 * verdicts, so they share one phase — and neither runs on the reconcile's hot path.
		 */
		const warm = (config: Config, scan: RomCandidate[]) =>
			Effect.gen(function* () {
				const lines: string[] = [];
				const { survivors } = enumerateTitles(config, scan);
				const artProvider = selectArtProvider(config, (l) => lines.push(l));
				if (artProvider) {
					const targets = survivors.map((s) => ({
						externalId: s.externalId,
						platform: s.platform,
						parsed: s.parsed,
						// A corrected title or a picked cover travels with the target, and is folded
						// into the cached verdict — so changing either actually re-resolves.
						identity: artIdentity(s.override),
					}));
					// warmArt mutates a working copy; the store persists it atomically.
					const working: { art: Record<string, ArtVerdict> } = {
						art: { ...(yield* cache.get).art },
					};
					const n = yield* Effect.promise(() =>
						warmArt(artProvider, targets, working, {
							log: (l) => lines.push(l),
						}),
					);
					if (n > 0) {
						yield* cache
							.update((c) => ({ ...c, art: working.art }))
							.pipe(Effect.ignore);
						lines.push(
							`art: resolved ${n} title(s) via ${artProvider.id.split(":")[0]}`,
						);
					}
				}

				const metaWorking: { meta: Record<string, MetaVerdict> } = {
					meta: { ...(yield* cache.get).meta },
				};
				const metaTargets = survivors.map((s) => ({
					externalId: s.externalId,
					// Platforms with no libretro catalogue (PS3, Wii U, Vita, Xbox 360, GameCube,
					// Saturn…) resolve to a cached `null` rather than being retried every sync.
					system: s.platform.libretroSystem,
					parsed: s.parsed,
				}));
				const metaCount = yield* Effect.promise(() =>
					warmMeta(metaSource, metaTargets, metaWorking, {
						log: (l) => lines.push(l),
					}),
				);
				if (metaCount > 0) {
					yield* cache
						.update((c) => ({ ...c, meta: metaWorking.meta }))
						.pipe(Effect.ignore);
					const withData = Object.values(metaWorking.meta).filter(
						(v) => v.meta !== null,
					).length;
					lines.push(
						`meta: looked up ${metaCount} title(s) via libretro-database (${withData} with data)`,
					);
				}
				yield* flush(lines);
			});

		/**
		 * The last compute's `external_id → command line`.
		 *
		 * Entries no longer carry their command to the host (it refuses an executable field from a
		 * plugin), so this is what answers the host's `/__launch` ask when a client picks a ROM
		 * tile. Refreshed by every compute, which is what keeps it honest across a config edit.
		 */
		let launchCommands: Record<string, string> = {};

		const computeWith = (withWarm: boolean) =>
			Effect.gen(function* () {
				const config = yield* cfg.load;
				const lines: string[] = [];
				const scan = scanAll(config, lines);
				yield* flush(lines);
				const detected = yield* detect(false);
				if (withWarm) yield* warm(config, scan);
				const cached = yield* cache.get;
				const result = computeDesired({
					config,
					scan,
					detected: [...detected],
					art: cached.art,
					meta: cached.meta,
					os,
				});
				launchCommands = result.commands;
				return { entries: result.entries, report: result.report };
			});

		/**
		 * Candidate games for a term — what the cover picker lists.
		 *
		 * Ids come back already prefixed with the provider FAMILY, so the UI writes the value it
		 * receives straight into `gameOverrides[].artGameId` without knowing the encoding.
		 */
		const searchArt = (term: string): Effect.Effect<ArtSearchResult, string> =>
			Effect.gen(function* () {
				const config = yield* loadOrDefault;
				const provider = selectArtProvider(config);
				const search = provider?.search?.bind(provider);
				// No searchable catalogue (libretro-thumbnails is a filename convention): say so, so
				// the UI offers the free-text title override instead of an empty picker.
				if (!provider || !search) return { provider: null, candidates: [] };
				const family = provider.id.split(":")[0] ?? provider.id;
				const found = yield* Effect.tryPromise({
					try: () => search(term),
					catch: (cause) => String(cause),
				});
				return {
					provider: family,
					candidates: found.map((c) => ({
						id: `${family}:${c.id}`,
						name: c.name,
						thumb: c.thumb,
					})),
				};
			});

		const resolveLaunch = (
			entry: string,
		): Effect.Effect<PluginLaunchTarget | null> =>
			Effect.gen(function* () {
				const hit = launchCommands[entry];
				if (hit !== undefined) return { command: hit };
				// A miss is not yet "not ours": the map is empty until the first compute lands, and a
				// ROM added since the last sync has no entry in it either. Recompute once — WITHOUT
				// art warming, which is network I/O the host is not waiting on — before answering
				// null, which the host reads as "this plugin disowns the entry".
				yield* computeWith(false).pipe(Effect.ignore);
				const second = launchCommands[entry];
				return second === undefined ? null : { command: second };
			});

		const engine = yield* makeSyncEngine<
			SyncReport,
			ReadonlyArray<ProviderEntry>,
			never
		>({
			compute: () => computeWith(true),
			apply: (entries) => provider.reconcile(PROVIDER_ID, entries),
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
				artProvider: selectArtProvider(config)?.id ?? null,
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
			preview: computeWith(false),
			detect,
			blocked,
			searchArt,
			resolveLaunch,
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
