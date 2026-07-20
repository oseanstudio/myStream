// The one HttpApi contract — HttpApiBuilder implements it server-side, AtomHttpApi
// derives the UI's typed client + atoms from it. No hand-mirrored types anywhere.
//
// Two routes sit OUTSIDE the HttpApi because neither is JSON: the SSE status feed
// (`effect/unstable/httpapi` has no event-stream media type at beta.99) and the cover-art
// proxy (image bytes). Both are plain HttpRouter routes; their paths live here so the UI
// and the server still share one definition.

import { ProviderEntry } from "@punktfunk/plugin-kit/wire";
import { Schema } from "effect";
import {
	HttpApi,
	HttpApiEndpoint,
	HttpApiGroup,
	HttpApiSchema,
} from "effect/unstable/httpapi";
import { EngineStatus, SyncReport } from "./domain.js";
import { ConfigInvalid, ExportUnavailable, SyncInProgress } from "./errors.js";

/** GET /api/config + PUT /api/config response: the authored raw shape, verbatim.
 *  The UI resolves it locally by decoding through the SHARED PlayniteConfigSchema. */
export const ConfigPayload = Schema.Struct({ raw: Schema.Unknown });
export type ConfigPayload = typeof ConfigPayload.Type;

/** GET /api/preview: the dry-run desired state (no art embedding, no host write). */
export const PreviewResult = Schema.Struct({
	entries: Schema.Array(ProviderEntry),
	report: SyncReport,
});
export type PreviewResult = typeof PreviewResult.Type;

export const PlayniteApi = HttpApi.make("playnite")
	.add(
		HttpApiGroup.make("status").add(
			HttpApiEndpoint.get("get", "/api/status", { success: EngineStatus }),
		),
	)
	.add(
		HttpApiGroup.make("config")
			.add(
				HttpApiEndpoint.get("get", "/api/config", { success: ConfigPayload }),
			)
			.add(
				HttpApiEndpoint.put("put", "/api/config", {
					payload: Schema.Unknown,
					success: ConfigPayload,
					error: ConfigInvalid.pipe(HttpApiSchema.status(400)),
				}),
			),
	)
	.add(
		HttpApiGroup.make("library").add(
			HttpApiEndpoint.get("preview", "/api/preview", {
				success: PreviewResult,
				error: ExportUnavailable.pipe(HttpApiSchema.status(503)),
			}),
		),
	)
	.add(
		HttpApiGroup.make("sync").add(
			HttpApiEndpoint.post("run", "/api/sync", {
				success: SyncReport,
				error: Schema.Union([
					SyncInProgress.pipe(HttpApiSchema.status(409)),
					ExportUnavailable.pipe(HttpApiSchema.status(503)),
				]),
			}),
		),
	);

/** The SSE status feed. Frames: `event: status`, data = EngineStatus JSON. */
export const EVENTS_PATH = "/api/events";
export const EVENTS_EVENT = "status";

/**
 * The cover-art proxy. Playnite art is LOCAL files on the host, which a browser cannot
 * load — so the SPA asks the plugin for them by path. The server only serves a path that
 * appears in the currently-ingested export (an allow-list, not an arbitrary file read).
 */
export const ART_PATH = "/api/art";

/**
 * Resolve one of the exporter's art references to something an `<img src>` can load.
 * Remote art (Playnite passes `http(s)` references through verbatim) and `data:` URLs are
 * already loadable; a local path goes through the allow-listed proxy above.
 */
export const artUrl = (
	prefix: string,
	reference: string | null | undefined,
): string | undefined => {
	if (reference === null || reference === undefined || reference === "") {
		return undefined;
	}
	if (/^(https?:|data:)/i.test(reference)) return reference;
	return `${prefix}${ART_PATH}?path=${encodeURIComponent(reference)}`;
};
