// The one HttpApi contract — HttpApiBuilder implements it server-side, AtomHttpApi derives
// the UI's typed client + atoms from it. No hand-mirrored types anywhere.
import { Schema } from "effect";
import {
	HttpApi,
	HttpApiEndpoint,
	HttpApiGroup,
	HttpApiSchema,
} from "effect/unstable/httpapi";
import {
	ActionResult,
	PluginStatus,
	Precondition,
	VhDevice,
} from "./domain.js";
import { ClientUnreachable, ConfigInvalid, RuleNotFound } from "./errors.js";

/** GET/PUT /api/config: the authored raw shape, verbatim. The UI resolves it locally by
 *  decoding through the SHARED VhConfigSchema, so defaults are never baked into the file. */
export const ConfigPayload = Schema.Struct({ raw: Schema.Unknown });
export type ConfigPayload = typeof ConfigPayload.Type;

/** GET /api/devices: what VirtualHere can see right now. */
export const DevicesPayload = Schema.Struct({
	devices: Schema.Array(VhDevice),
	/**
	 * The client answered but says it is not installed as a service — it will die with the
	 * desktop session, which users experience as random mid-session strands (design §12.3).
	 */
	notRunningAsService: Schema.Boolean,
});
export type DevicesPayload = typeof DevicesPayload.Type;

export const DiagnosticsPayload = Schema.Struct({
	checks: Schema.Array(Precondition),
});
export type DiagnosticsPayload = typeof DiagnosticsPayload.Type;

/** POST /api/bind and /api/release bodies. `release` with no ruleId releases everything. */
export const RuleRef = Schema.Struct({ ruleId: Schema.String });
export type RuleRef = typeof RuleRef.Type;
export const ReleaseRef = Schema.Struct({
	ruleId: Schema.optionalKey(Schema.String),
});
export type ReleaseRef = typeof ReleaseRef.Type;

export const VirtualHereApi = HttpApi.make("virtualhere")
	.add(
		HttpApiGroup.make("status").add(
			HttpApiEndpoint.get("get", "/api/status", { success: PluginStatus }),
		),
	)
	.add(
		HttpApiGroup.make("devices")
			.add(
				HttpApiEndpoint.get("list", "/api/devices", {
					success: DevicesPayload,
					error: ClientUnreachable.pipe(HttpApiSchema.status(503)),
				}),
			)
			.add(
				HttpApiEndpoint.get("diagnostics", "/api/diagnostics", {
					success: DiagnosticsPayload,
				}),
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
		HttpApiGroup.make("binding")
			.add(
				// One typed error only. Everything else a bind can run into — an ambiguous
				// name, a device the couch isn't sharing, a refused USE — is a NORMAL outcome
				// the binder reports as `ok: false` with an explanation, not a transport
				// failure. (A `Schema.Union` of annotated errors also silently loses the
				// per-member status and answers 500, which is how this was caught.)
				HttpApiEndpoint.post("bind", "/api/bind", {
					payload: RuleRef,
					success: ActionResult,
					error: RuleNotFound.pipe(HttpApiSchema.status(404)),
				}),
			)
			.add(
				HttpApiEndpoint.post("release", "/api/release", {
					payload: ReleaseRef,
					success: ActionResult,
				}),
			),
	);

/** The SSE status feed — outside the HttpApi (no event-stream media type in httpapi).
 *  Frames: `event: status`, data = PluginStatus JSON. */
export const EVENTS_PATH = "/api/events";
export const EVENTS_EVENT = "status";
