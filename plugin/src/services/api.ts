// The HttpApi implementation + SSE route, composed as the Layer `serveUi` mounts.
// Built from live service VALUES (not layers) so the handler runtime shares the plugin
// runtime's singletons (one engine, one config service).
import {
	type CacheStore,
	type ConfigService,
	httpApiEnv,
	sseRoute,
} from "@punktfunk/plugin-kit";
import {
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
}

const emulatorsPayload = (
	deps: ApiDeps,
	force: boolean,
): Effect.Effect<EmulatorsPayload> =>
	Effect.gen(function* () {
		const detected = yield* deps.sync.detect(force);
		const at = (yield* deps.cache.get).detect?.at ?? null;
		return { detected, detectedAt: at };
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

	const syncGroup = HttpApiBuilder.group(RomManagerApi, "sync", (h) =>
		h.handle("run", () =>
			deps.sync.engine.sync("manual").pipe(
				Effect.orDie, // a SyncError is a 500; the 409 stays typed below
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
					libraryGroup,
					catalogGroup,
					syncGroup,
				),
			),
			Layer.provide(httpApiEnv),
		),
		// EngineStatus is an identity codec (plain JSON shape) — default JSON encode.
		sseRoute(EVENTS_PATH, deps.sync.statusChanges, { event: EVENTS_EVENT }),
	);
};
