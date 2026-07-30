// The idle sweep (design §8, layer 4): if we are holding a device while nothing is actually
// happening, hand it back. This is the belt-and-braces against a lost stop event — the
// binder's own state machine should never need it, and every time it fires, something else
// went wrong.
//
// Truth comes from the host's REST status, not from our own event bookkeeping. Events are
// what we might have MISSED (the plugin restarting mid-stream sees no `stream.started`), so
// asking the host is the only way to be sure.
import type { HostClientService } from "@punktfunk/plugin-kit";
import type { Config } from "@virtualhere/contract";
import { Effect, Schema } from "effect";
import type { BinderService } from "./binder.js";

/** The two fields of `GET /api/v1/status` this decision needs. Decoded loosely on purpose:
 *  a newer host may add fields, and an older one must not break the sweep. */
const HostActivity = Schema.Struct({
	video_streaming: Schema.Boolean,
	active_sessions: Schema.Number,
});
export type HostActivity = typeof HostActivity.Type;

const decodeActivity = Schema.decodeUnknownOption(HostActivity);

export type SweepVerdict =
	| { readonly sweep: false; readonly why: string }
	| { readonly sweep: true; readonly why: string };

/**
 * Should we release everything right now? Pure, so the one decision that can take a device
 * away from a live session is testable without a host.
 *
 * `bindOn: "client"` deliberately never sweeps: the host reports paired clients, not
 * CONNECTED ones, so there is no signal that distinguishes "the couch disconnected" from
 * "the couch is sitting in its library not streaming". Releasing on the latter would break
 * exactly what that mode promises. Better to rely on `client.disconnected` and the
 * reconcile-on-start backstop than to guess.
 */
export const shouldSweep = (
	config: Config,
	holding: number,
	activity: HostActivity | undefined,
): SweepVerdict => {
	if (!config.idleSweep) return { sweep: false, why: "idle sweep is disabled" };
	if (holding === 0) return { sweep: false, why: "holding nothing" };
	if (config.bindOn === "client") {
		return {
			sweep: false,
			why: "bindOn=client has no idle signal (the host reports paired clients, not connected ones)",
		};
	}
	if (activity === undefined) {
		// A host we cannot read is not evidence of idleness.
		return { sweep: false, why: "host status unavailable" };
	}
	// Deliberately conservative: BOTH signals must be idle, whatever the trigger. This is a
	// backstop — the real release comes from the stop event — so it should never be the
	// thing that takes a device away from something still running. Video streaming with
	// zero sessions is contradictory host state; refusing to sweep on it costs nothing.
	if (activity.video_streaming) {
		return { sweep: false, why: "a stream is running" };
	}
	if (activity.active_sessions > 0) {
		return { sweep: false, why: "a session is live" };
	}
	return {
		sweep: true,
		why: "nothing is streaming and no session is live",
	};
};

/** One sweep pass. Never throws: a failure here must not kill the background fiber. */
export const idleSweepTick = (
	host: HostClientService,
	binder: BinderService,
	config: Config,
): Effect.Effect<void> =>
	Effect.gen(function* () {
		const held = yield* binder.held;
		if (held.length === 0) return;

		const activity = yield* host.request("GET", "/status").pipe(
			Effect.map((raw) => decodeActivity(raw)),
			Effect.map((o) => (o._tag === "Some" ? o.value : undefined)),
			Effect.catch(() => Effect.succeed(undefined)),
		);

		const verdict = shouldSweep(config, held.length, activity);
		if (!verdict.sweep) return;

		yield* Effect.logWarning(
			`binder: idle sweep — ${verdict.why}, but ${held.length} binding(s) still held; handing them back`,
		);
		yield* binder.releaseAll("idle sweep");
	});
