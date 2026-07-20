// RomSync — the plugin's engine service: wires the pure domain (scan → detect → warm →
// computeDesired) into the kit's generic SyncEngine (poll/watch/debounce/coalesce/
// fingerprint) and the ProviderClient reconcile. Also owns the EngineStatus assembly the
// API and the SSE feed share, and the side-effect-light preview the Library page uses.

import * as nodePath from "node:path";
import {
	type LastSync,
	makeSyncEngine,
	ProviderClient,
	type SyncEngine,
} from "@punktfunk/plugin-kit";
import type { ProviderEntry } from "@punktfunk/plugin-kit/wire";
import {
	type Config,
	type DetectedEmulator,
	type EngineStatus,
	resolveConfig,
	type SyncReport,
} from "@rom-manager/contract";
import { Context, Duration, Effect, Layer, type Scope, Stream } from "effect";
import {
	type ArtVerdict,
	selectArtProvider,
	warmArt,
} from "../art/provider.js";
import {
	detectAll,
	realDetectEnv,
	resolveEmulators,
} from "../domain/emulators.js";
import { resolvePlatforms } from "../domain/platforms.js";
import { currentOs } from "../domain/quote.js";
import { computeDesired, enumerateTitles } from "../domain/reconcile.js";
import { type RomCandidate, realScanFs, scanRoot } from "../domain/scanner.js";
import { RomCache } from "./cache.js";
import { RomConfig } from "./config.js";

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

		/** Warm the art cache for everything the current scan will include (best-effort). */
		const warm = (config: Config, scan: RomCandidate[]) =>
			Effect.gen(function* () {
				const lines: string[] = [];
				const artProvider = selectArtProvider(config, (l) => lines.push(l));
				if (artProvider) {
					const { survivors } = enumerateTitles(config, scan);
					const targets = survivors.map((s) => ({
						externalId: s.externalId,
						platform: s.platform,
						parsed: s.parsed,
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
				yield* flush(lines);
			});

		const computeWith = (withWarm: boolean) =>
			Effect.gen(function* () {
				const config = yield* cfg.load;
				const lines: string[] = [];
				const scan = scanAll(config, lines);
				yield* flush(lines);
				const detected = yield* detect(false);
				if (withWarm) yield* warm(config, scan);
				const art = (yield* cache.get).art;
				const result = computeDesired({
					config,
					scan,
					detected: [...detected],
					art,
					os,
				});
				return { entries: result.entries, report: result.report };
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
