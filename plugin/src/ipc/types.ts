// The IPC seam's shape. Two backends implement `send`; nothing above this file knows which
// one is in use (design §5).
import { Data, type Effect } from "effect";

/** The verb could not be delivered, or no reply came back in time. */
export class VhIpcError extends Data.TaggedError("VhIpcError")<{
	readonly verb: string;
	readonly reason: string;
	readonly cause?: unknown;
}> {
	override get message(): string {
		return `virtualhere: "${this.verb}" failed — ${this.reason}`;
	}
}

/** VirtualHere answered, but refused the verb (`FAILED`, or `ERROR: <desc>`). */
export class VhVerbRejected extends Data.TaggedError("VhVerbRejected")<{
	readonly verb: string;
	readonly reply: string;
}> {
	override get message(): string {
		return `virtualhere refused "${this.verb}": ${this.reply}`;
	}
}

export interface VhIpcBackend {
	/** Which transport is live — surfaced in diagnostics so support threads are unambiguous. */
	readonly kind: "pipe" | "exec";
	/**
	 * Send one verb, return its reply text. Callers get the raw reply; interpreting it
	 * (`OK` / `FAILED` / a device listing) belongs to the caller.
	 */
	readonly send: (verb: string) => Effect.Effect<string, VhIpcError>;
}

/**
 * VirtualHere's documented internal timeout is 5 s; we allow headroom and then give up
 * rather than hang a fiber forever. (The vendor `-t` wrapper hanging indefinitely is
 * exactly what the M0 spike found on Windows — we never inherit that failure mode.)
 */
export const IPC_TIMEOUT_MS = 8_000;
