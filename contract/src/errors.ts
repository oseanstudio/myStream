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

// Deliberately NOT errors here: an ambiguous name match, a device the couch is not
// sharing, and a `USE` VirtualHere refuses. Those are ordinary outcomes of asking to bind —
// the binder reports them as `ActionResult { ok: false, detail }` with a sentence the
// operator can act on. Only "that rule does not exist" is a genuine client mistake.
