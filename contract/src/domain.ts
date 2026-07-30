// Domain DTOs — what the binder exposes about the world and about itself. Schema-backed so
// they can cross the wire unchanged when the M2 UI arrives.
import { Schema } from "effect";
import { BindTrigger } from "./config.js";

/** One device VirtualHere can see, as parsed from `LIST`. */
export const VhDevice = Schema.Struct({
	/** `server.port` — the handle every verb takes. */
	address: Schema.String,
	name: Schema.String,
	/** The server (hub) the device hangs off, when the listing names one. */
	server: Schema.optionalKey(Schema.String),
	/** Who currently holds it, when VirtualHere says so ("In use by …"). */
	inUseBy: Schema.optionalKey(Schema.String),
});
export type VhDevice = typeof VhDevice.Type;

/**
 * What caused a binding, and therefore what has to end for it to be released. Release fires
 * only for the OWNING trigger — a second client's stream ending must not hand back the
 * first client's wheel (design §7).
 */
export const BindingOwner = Schema.Struct({
	trigger: BindTrigger,
	/** punktfunk client name that owns it. */
	client: Schema.String,
	/** Session id, when the owning trigger is `session`. */
	sessionId: Schema.optionalKey(Schema.Number),
	/** App id, when the owning trigger is `stream` and the event carried one. */
	app: Schema.optionalKey(Schema.String),
});
export type BindingOwner = typeof BindingOwner.Type;

/**
 * A binding we believe we hold. Persisted to `held.json` BEFORE the `USE` that creates it,
 * so a crash always leaves a superset of reality and never a subset (design §8).
 */
export const Held = Schema.Struct({
	ruleId: Schema.String,
	address: Schema.String,
	deviceName: Schema.optionalKey(Schema.String),
	owner: BindingOwner,
	boundAtMs: Schema.Number,
});
export type Held = typeof Held.Type;

export const Journal = Schema.Struct({
	held: Schema.Array(Held),
});
export type Journal = typeof Journal.Type;

/** One precondition check with its remedy — the §12 diagnostics ladder. */
export const Precondition = Schema.Struct({
	id: Schema.String,
	label: Schema.String,
	ok: Schema.Boolean,
	detail: Schema.String,
	/** What the operator should do about it. Absent when `ok`. */
	remedy: Schema.optionalKey(Schema.String),
});
export type Precondition = typeof Precondition.Type;

export const BinderStatus = Schema.Struct({
	held: Schema.Array(Held),
	/** Rules that matched a live trigger but could not bind, with why. */
	contended: Schema.Array(
		Schema.Struct({ ruleId: Schema.String, reason: Schema.String }),
	),
	lastError: Schema.optionalKey(Schema.String),
});
export type BinderStatus = typeof BinderStatus.Type;
