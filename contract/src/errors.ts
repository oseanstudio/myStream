// API errors — Schema-backed so they cross the wire typed; status set per-endpoint via
// HttpApiSchema.status in api.ts.
import { Schema } from "effect";

/** PUT /api/config body failed schema validation. → 400 */
export class ConfigInvalid extends Schema.TaggedErrorClass<ConfigInvalid>()(
	"ConfigInvalid",
	{ issues: Schema.String },
) {}

/** A sync pass is already running (the trigger was coalesced). → 409 */
export class SyncInProgress extends Schema.TaggedErrorClass<SyncInProgress>()(
	"SyncInProgress",
	{},
) {}

/** Scan/compute failed. → 500 */
export class ScanFailed extends Schema.TaggedErrorClass<ScanFailed>()(
	"ScanFailed",
	{ message: Schema.String },
) {}

/**
 * A sync pass ran and failed — most often the host refusing the reconcile. → 500
 *
 * Exists because the handler used to `Effect.orDie` here: a defect is not one of the endpoint's
 * declared errors, so the 500 carried a body the UI's typed client could not decode, and every
 * refusal — including ones whose message named the exact fix — surfaced as "Decode error".
 * `message` is the whole chain (`sync (manual) failed: PUT /library/… failed: <the host's words>`).
 */
export class SyncFailed extends Schema.TaggedErrorClass<SyncFailed>()(
	"SyncFailed",
	{ message: Schema.String },
) {}

/** Emulator detection failed. → 500 */
export class DetectFailed extends Schema.TaggedErrorClass<DetectFailed>()(
	"DetectFailed",
	{ message: Schema.String },
) {}

/** The host rejected or could not receive the folder-access request. → 500 */
export class AccessFailed extends Schema.TaggedErrorClass<AccessFailed>()(
	"AccessFailed",
	{ message: Schema.String },
) {}

/** An action the plugin could not take; `message` is the sentence the page shows. → 400 */
export class ActionFailed extends Schema.TaggedErrorClass<ActionFailed>()(
	"ActionFailed",
	{ message: Schema.String },
) {}

/** No such game, system or source. → 404 */
export class NotFound extends Schema.TaggedErrorClass<NotFound>()("NotFound", {
	what: Schema.String,
}) {}
