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

/** Emulator detection failed. → 500 */
export class DetectFailed extends Schema.TaggedErrorClass<DetectFailed>()(
	"DetectFailed",
	{ message: Schema.String },
) {}
