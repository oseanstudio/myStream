// API errors — Schema-backed so they cross the wire typed once the M2 UI contract lands.
// The plugin's internal failures use Data.TaggedError (see plugin/src/ipc/types.ts); these
// are the ones an HTTP client is meant to see.
import { Schema } from "effect";

/** PUT /api/config body failed schema validation. → 400 */
export class ConfigInvalid extends Schema.TaggedErrorClass<ConfigInvalid>()(
	"ConfigInvalid",
	{ issues: Schema.String },
) {}

/** The VirtualHere client could not be reached (not installed, not running, no reply). → 503 */
export class ClientUnreachable extends Schema.TaggedErrorClass<ClientUnreachable>()(
	"ClientUnreachable",
	{ detail: Schema.String },
) {}

/** A rule id in the request does not exist in config. → 404 */
export class RuleNotFound extends Schema.TaggedErrorClass<RuleNotFound>()(
	"RuleNotFound",
	{ ruleId: Schema.String },
) {}

/**
 * A name match selected more than one visible device. Binding the wrong one is worse than
 * binding nothing, so this is an error rather than a coin flip (design §6). → 409
 */
export class DeviceAmbiguous extends Schema.TaggedErrorClass<DeviceAmbiguous>()(
	"DeviceAmbiguous",
	{ ruleId: Schema.String, candidates: Schema.Array(Schema.String) },
) {}

/** VirtualHere refused the verb (`FAILED` / `ERROR: …`). → 502 */
export class VerbFailed extends Schema.TaggedErrorClass<VerbFailed>()(
	"VerbFailed",
	{ verb: Schema.String, reply: Schema.String },
) {}
