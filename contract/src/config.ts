// The config model. ONE schema: the Encoded side IS the authored file shape, the Type side
// is the fully-resolved shape the binder consumes. Defaults live ONLY here
// (`withDecodingDefaultKey` + encodingStrategy "omit"), so the kit's ConfigService persists
// the raw shape verbatim and a save never bakes defaults into the file.
//
// Design: planning `design/virtualhere-plugin.md` §6.
import { Effect, Schema } from "effect";

const withDefault = <S extends Schema.Top>(schema: S, value: S["Encoded"]) =>
	schema.pipe(
		Schema.withDecodingDefaultKey(Effect.succeed(value), {
			encodingStrategy: "omit",
		}),
	);

/**
 * When a binding is taken and given back (design §6).
 *
 * - `stream` (default): while video actually flows. Narrowest useful window, and the only
 *   trigger whose events carry BOTH the client and the app, so both filters work.
 * - `session`: for the length of a streaming session.
 * - `client`: from connect to disconnect — the widest window (the SDK example's behaviour).
 */
export const BindTrigger = Schema.Literals(["stream", "session", "client"]);
export type BindTrigger = typeof BindTrigger.Type;

/**
 * How a rule finds its device. `address` (VirtualHere's `server.port`, e.g. `couch-deck.11`)
 * wins when both are set; `name` is a case-insensitive substring resolved against `LIST` at
 * bind time and is the durable handle — addresses churn when the couch reboots or the device
 * moves port (design §6).
 */
export const DeviceMatch = Schema.Struct({
	address: Schema.optionalKey(Schema.String),
	name: Schema.optionalKey(Schema.String),
});
export type DeviceMatch = typeof DeviceMatch.Type;

/** One operator-authored passthrough rule. */
export const VhRule = Schema.Struct({
	/** Stable id, referenced by the CLI and (M2) the UI. */
	id: Schema.String,
	match: DeviceMatch,
	/** Only bind for this punktfunk client name. Absent = any client. */
	forClient: Schema.optionalKey(Schema.String),
	/** Only bind for this app id (`steam:244210`). Absent = any. `bindOn: "stream"` only. */
	forApp: Schema.optionalKey(Schema.String),
	enabled: withDefault(Schema.Boolean, true),
});
export type VhRule = typeof VhRule.Type;

export const VhConfigSchema = Schema.Struct({
	/**
	 * Absolute path to the VirtualHere client binary. Linux/macOS only — the Windows backend
	 * talks the named pipe and needs no binary at all. Absent = resolve from PATH over the
	 * known names.
	 */
	clientBinary: Schema.optionalKey(Schema.String),
	bindOn: withDefault(BindTrigger, "stream"),
	/** Seconds between watchdog reconciles while holding a binding. 0 disables. */
	watchdogSecs: withDefault(Schema.Number, 30),
	/** Release anything held while no session/stream is active (belt-and-braces, design §8). */
	idleSweep: withDefault(Schema.Boolean, true),
	rules: withDefault(Schema.Array(VhRule), []),
});

/** The fully-resolved config the binder consumes. */
export type Config = typeof VhConfigSchema.Type;
/** The on-disk config as authored (all defaulted keys optional). */
export type RawConfig = typeof VhConfigSchema.Encoded;

/** Resolve an authored raw config to the total shape. Throws on an invalid shape. */
export const resolveConfig = (raw: unknown): Config =>
	Schema.decodeUnknownSync(VhConfigSchema)(raw);

/**
 * VirtualHere's device address form (`server.port`). Validated before it ever reaches the
 * IPC, so operator config cannot smuggle extra comma-separated arguments into a verb
 * (design §11).
 */
export const ADDRESS_RE = /^[\w.-]+\.\d+$/;

export const isAddress = (s: string): boolean => ADDRESS_RE.test(s);
