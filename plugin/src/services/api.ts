// The HttpApi implementation + SSE route, composed as the Layer `serveUi` mounts.
// Built from live service VALUES (not layers) so the handler runtime shares the plugin
// runtime's singletons (one engine, one config service).
import {
	type CacheStore,
	type ConfigService,
	HostClient,
	type HostClientService,
	httpApiEnv,
	requestAccess,
	sseRoute,
} from "@punktfunk/plugin-kit";
import {
	AccessFailed,
	ArtSearchFailed,
	ConfigInvalid,
	DetectFailed,
	type EmulatorsPayload,
	EVENTS_EVENT,
	EVENTS_PATH,
	type Platform,
	type RomConfigSchema,
	RomManagerApi,
	resolveConfig,
	ScanFailed,
	SyncFailed,
	SyncInProgress,
} from "@rom-manager/contract";
import { Effect, Layer } from "effect";
import type { HttpRouter } from "effect/unstable/http";
import { HttpApiBuilder } from "effect/unstable/httpapi";
import { resolvePlatforms } from "../domain/platforms.js";
import type { CacheSchema } from "./cache.js";
import type { RomSyncService } from "./engine.js";

export interface ApiDeps {
	readonly sync: RomSyncService;
	readonly config: ConfigService<typeof RomConfigSchema>;
	readonly cache: CacheStore<typeof CacheSchema>;
	readonly host: HostClientService;
}

const emulatorsPayload = (
	deps: ApiDeps,
	force: boolean,
): Effect.Effect<EmulatorsPayload> =>
	Effect.gen(function* () {
		const detected = yield* deps.sync.detect(force);
		const at = (yield* deps.cache.get).detect?.at ?? null;
		const blocked = yield* deps.sync.blocked;
		return { detected, detectedAt: at, blocked };
	});

export const makeApi = (
	deps: ApiDeps,
): Layer.Layer<never, never, HttpRouter.HttpRouter> => {
	const statusGroup = HttpApiBuilder.group(RomManagerApi, "status", (h) =>
		h.handle("get", () => deps.sync.status),
	);

	const configGroup = HttpApiBuilder.group(RomManagerApi, "config", (h) =>
		h
			.handle("get", () =>
				deps.config.loadRaw.pipe(
					Effect.map((raw) => ({ raw: raw as unknown })),
					Effect.orDie,
				),
			)
			.handle("put", ({ payload }) =>
				deps.config.saveRaw(payload).pipe(
					Effect.mapError((e) => new ConfigInvalid({ issues: String(e) })),
					// Loops restart + resync in the background; the PUT answers immediately.
					Effect.tap(() => Effect.forkDetach(deps.sync.engine.reconfigure)),
					Effect.map(() => ({ raw: payload as unknown })),
				),
			),
	);

	const accessGroup = HttpApiBuilder.group(RomManagerApi, "access", (h) =>
		h.handle("request", ({ payload }) =>
			requestAccess(payload.paths, "ROM Manager").pipe(
				Effect.provideService(HostClient, deps.host),
				Effect.map((outcomes) => ({ outcomes })),
				Effect.mapError((e) => new AccessFailed({ message: e.message })),
			),
		),
	);

	const libraryGroup = HttpApiBuilder.group(RomManagerApi, "library", (h) =>
		h.handle("preview", () =>
			deps.sync.preview.pipe(
				Effect.mapError((e) => new ScanFailed({ message: String(e) })),
			),
		),
	);

	const catalogGroup = HttpApiBuilder.group(RomManagerApi, "catalog", (h) =>
		h
			.handle("platforms", () =>
				deps.config.load.pipe(
					Effect.orElseSucceed(() => resolveConfig({})),
					Effect.map(
						(config) =>
							[
								...resolvePlatforms(config.platforms).values(),
							] as Array<Platform>,
					),
				),
			)
			.handle("emulators", () => emulatorsPayload(deps, false))
			.handle("detect", () =>
				emulatorsPayload(deps, true).pipe(
					Effect.mapError((e) => new DetectFailed({ message: String(e) })),
				),
			),
	);

	const artGroup = HttpApiBuilder.group(RomManagerApi, "art", (h) =>
		h.handle("search", ({ payload }) =>
			deps.sync
				.searchArt(payload.term)
				.pipe(Effect.mapError((message) => new ArtSearchFailed({ message }))),
		),
	);

	const syncGroup = HttpApiBuilder.group(RomManagerApi, "sync", (h) =>
		h.handle("run", () =>
			deps.sync.engine.sync("manual").pipe(
				// A failed pass is a DECLARED 500 carrying the reason, not a defect. `Effect.orDie`
				// here meant the response body matched no declared error schema, so the UI reported
				// only "Decode error" — and a host refusing the reconcile, the single most likely
				// cause, said nothing at all. `SyncError.message` is the full chain down to the
				// host's own sentence.
				Effect.mapError((e) => new SyncFailed({ message: String(e) })),
				Effect.flatMap((outcome) =>
					outcome._tag === "AlreadyRunning"
						? Effect.fail(new SyncInProgress())
						: Effect.succeed(outcome.report),
				),
			),
		),
	);

	return Layer.mergeAll(
		HttpApiBuilder.layer(RomManagerApi).pipe(
			Layer.provide(
				Layer.mergeAll(
					statusGroup,
					configGroup,
					accessGroup,
					libraryGroup,
					catalogGroup,
					artGroup,
					syncGroup,
				),
			),
			Layer.provide(httpApiEnv),
		),
		// EngineStatus is an identity codec (plain JSON shape) — default JSON encode.
		sseRoute(EVENTS_PATH, deps.sync.statusChanges, { event: EVENTS_EVENT }),
	);
};
