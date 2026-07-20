// The HttpApi implementation + the two non-JSON routes (SSE status feed, cover-art
// proxy), composed as the Layer `serveUi` mounts. Built from live service VALUES (not
// layers) so the handler runtime shares the plugin runtime's singletons — one engine, one
// config service.
import {
	ART_PATH,
	ConfigInvalid,
	EVENTS_EVENT,
	EVENTS_PATH,
	ExportUnavailable,
	PlayniteApi,
	type PlayniteConfigSchema,
	SyncInProgress,
} from "@playnite/contract";
import {
	type ConfigService,
	httpApiEnv,
	sseRoute,
} from "@punktfunk/plugin-kit";
import { Effect, Layer } from "effect";
import { HttpRouter, HttpServerResponse } from "effect/unstable/http";
import { HttpApiBuilder } from "effect/unstable/httpapi";
import type { PlayniteSyncService } from "./engine.js";

export interface ApiDeps {
	readonly sync: PlayniteSyncService;
	readonly config: ConfigService<typeof PlayniteConfigSchema>;
}

/**
 * `GET /api/art?path=<abs>` — the cover-art proxy. Playnite art is local files on the
 * host, which the SPA cannot load, so it asks us for the bytes. The engine only answers
 * for a path the CURRENT export references (see `artPaths`), so this is an allow-list
 * lookup, not an arbitrary file read; anything else is a flat 404.
 */
const artRoute = (
	deps: ApiDeps,
): Layer.Layer<never, never, HttpRouter.HttpRouter> =>
	HttpRouter.add("GET", ART_PATH, (request) =>
		Effect.gen(function* () {
			const file = new URL(request.url, "http://localhost").searchParams.get(
				"path",
			);
			if (file === null || file === "") {
				return HttpServerResponse.empty({ status: 400 });
			}
			const art = yield* deps.sync.art(file);
			if (art === undefined) return HttpServerResponse.empty({ status: 404 });
			return HttpServerResponse.uint8Array(art.bytes, {
				contentType: art.contentType,
				// Playnite art files are content-addressed by Playnite; the path changes
				// when the picture does, so a long private cache is safe.
				headers: { "cache-control": "private, max-age=3600" },
			});
		}),
	);

export const makeApi = (
	deps: ApiDeps,
): Layer.Layer<never, never, HttpRouter.HttpRouter> => {
	const statusGroup = HttpApiBuilder.group(PlayniteApi, "status", (h) =>
		h.handle("get", () => deps.sync.status),
	);

	const configGroup = HttpApiBuilder.group(PlayniteApi, "config", (h) =>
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

	const libraryGroup = HttpApiBuilder.group(PlayniteApi, "library", (h) =>
		h.handle("preview", () => deps.sync.preview),
	);

	const syncGroup = HttpApiBuilder.group(PlayniteApi, "sync", (h) =>
		h.handle("run", () =>
			deps.sync.engine.sync("manual").pipe(
				// A SyncError wraps whatever compute/apply failed with; an unreadable export
				// is the one case the UI can act on, so it stays a typed 503.
				Effect.mapError((e) =>
					e.cause instanceof ExportUnavailable
						? e.cause
						: new ExportUnavailable({ message: String(e.cause) }),
				),
				Effect.flatMap((outcome) =>
					outcome._tag === "AlreadyRunning"
						? Effect.fail(new SyncInProgress())
						: Effect.succeed(outcome.report),
				),
			),
		),
	);

	return Layer.mergeAll(
		HttpApiBuilder.layer(PlayniteApi).pipe(
			Layer.provide(
				Layer.mergeAll(statusGroup, configGroup, libraryGroup, syncGroup),
			),
			Layer.provide(httpApiEnv),
		),
		// EngineStatus is an identity codec (plain JSON shape) — default JSON encode.
		sseRoute(EVENTS_PATH, deps.sync.statusChanges, { event: EVENTS_EVENT }),
		artRoute(deps),
	);
};
