// The one HttpApi contract — HttpApiBuilder implements it server-side, AtomHttpApi
// derives the UI's typed client + atoms from it. No hand-mirrored types anywhere.

import { ProviderEntry } from "@punktfunk/plugin-kit/wire";
import { Schema } from "effect";
import {
	HttpApi,
	HttpApiEndpoint,
	HttpApiGroup,
	HttpApiSchema,
} from "effect/unstable/httpapi";
import {
	DetectedEmulator,
	EngineStatus,
	Platform,
	SyncReport,
} from "./domain.js";
import {
	AccessFailed,
	ConfigInvalid,
	DetectFailed,
	ScanFailed,
	SyncFailed,
	SyncInProgress,
} from "./errors.js";

/** GET /api/config + PUT /api/config response: the authored raw shape, verbatim.
 *  The UI resolves it locally by decoding through the SHARED RomConfigSchema. */
export const ConfigPayload = Schema.Struct({ raw: Schema.Unknown });
export type ConfigPayload = typeof ConfigPayload.Type;

/** GET /api/preview: the dry-run desired state (cached art only — no warming). */
export const PreviewResult = Schema.Struct({
	entries: Schema.Array(ProviderEntry),
	report: SyncReport,
});
export type PreviewResult = typeof PreviewResult.Type;

/**
 * A candidate directory that is installed but unreadable by the plugin runner — on Windows the
 * runner is `NT AUTHORITY\LocalService`, which holds no ACE inside a user profile. Surfaced instead of a
 * silent "not detected".
 */
export const BlockedPath = Schema.Struct({
	path: Schema.String,
});
export type BlockedPath = typeof BlockedPath.Type;

/** POST /api/access: folders the console asks the host to put before the operator. */
export const AccessRequestPayload = Schema.Struct({
	paths: Schema.Array(
		Schema.Union([
			Schema.String,
			Schema.Struct({
				path: Schema.String,
				/** A folder the plugin writes into (a RomM download folder). */
				write: Schema.optionalKey(Schema.Boolean),
			}),
		]),
	),
});
export type AccessRequestPayload = typeof AccessRequestPayload.Type;

/** One host decision for a requested folder. */
export const AccessRequestOutcome = Schema.Struct({
	path: Schema.String,
	outcome: Schema.String,
});
export type AccessRequestOutcome = typeof AccessRequestOutcome.Type;

export const AccessRequestResult = Schema.Struct({
	outcomes: Schema.Array(AccessRequestOutcome),
});
export type AccessRequestResult = typeof AccessRequestResult.Type;

export const EmulatorsPayload = Schema.Struct({
	detected: Schema.Array(DetectedEmulator),
	detectedAt: Schema.NullOr(Schema.Number),
	blocked: Schema.Array(BlockedPath),
	/**
	 * Emulators the library needs and no copy provides, by id, with the host's answer to the
	 * install this plugin asked for: `pending`, `granted`, `denied`, or `refused:<rule>`.
	 */
	requests: Schema.Record(Schema.String, Schema.String),
});
export type EmulatorsPayload = typeof EmulatorsPayload.Type;

export const RomManagerApi = HttpApi.make("rom-manager")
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
		HttpApiGroup.make("access").add(
			HttpApiEndpoint.post("request", "/api/access", {
				payload: AccessRequestPayload,
				success: AccessRequestResult,
				error: AccessFailed.pipe(HttpApiSchema.status(500)),
			}),
		),
	)
	.add(
		HttpApiGroup.make("library").add(
			HttpApiEndpoint.get("preview", "/api/preview", {
				success: PreviewResult,
				error: ScanFailed.pipe(HttpApiSchema.status(500)),
			}),
		),
	)
	.add(
		HttpApiGroup.make("catalog")
			.add(
				HttpApiEndpoint.get("platforms", "/api/platforms", {
					success: Schema.Array(Platform),
				}),
			)
			.add(
				HttpApiEndpoint.get("emulators", "/api/emulators", {
					success: EmulatorsPayload,
				}),
			)
			.add(
				HttpApiEndpoint.post("detect", "/api/detect", {
					success: EmulatorsPayload,
					error: DetectFailed.pipe(HttpApiSchema.status(500)),
				}),
			),
	)
	.add(
		HttpApiGroup.make("sync").add(
			HttpApiEndpoint.post("run", "/api/sync", {
				success: SyncReport,
				// Two declared errors, not one: a coalesced trigger (409) and a pass that actually
				// failed (500). The latter used to be an undeclared defect, which is what made a
				// refused sync undecodable to the UI.
				error: [
					SyncInProgress.pipe(HttpApiSchema.status(409)),
					SyncFailed.pipe(HttpApiSchema.status(500)),
				],
			}),
		),
	);

/** The SSE status feed — outside the HttpApi (no event-stream media type in httpapi).
 *  Frames: `event: status`, data = EngineStatus JSON. */
export const EVENTS_PATH = "/api/events";
export const EVENTS_EVENT = "status";
