// The idle sweep (design §8, layer 4): if we are holding a device while nothing is actually
// happening, hand it back. This is the belt-and-braces against a lost stop event — the
// binder's own state machine should never need it, and every time it fires, something else
// went wrong.
//
// Truth is the host's REST status wherever the host has it, because events are exactly what
// a plugin restarted mid-stream never saw. The one thing REST cannot answer is "who is
// CONNECTED" (`RuntimeStatus` counts *paired* clients), so `bindOn: "client"` also consults
// the plugin's own connected-client count — sound because the SDK reconnects with
// `Last-Event-ID` and the host replays from its ring, and announces an unreplayable gap with
// a `dropped` marker that the caller answers by releasing rather than by trusting itself.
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
 * `connectedClients` is the plugin's own count, tracked from `client.connected` /
 * `client.disconnected`. That bookkeeping is trustworthy because the SDK reconnects with
 * `Last-Event-ID` and the host replays from its ring — and when the gap is too large to
 * replay, the host says so with a `dropped` marker, which the caller answers by releasing
 * and resetting rather than by trusting a stale count. `RuntimeStatus` has no
 * connected-client field, so this is the only signal available for `bindOn: "client"`.
 */
export const shouldSweep = (
	config: Config,
	holding: number,
	activity: HostActivity | undefined,
	connectedClients: number,
): SweepVerdict => {
	if (!config.idleSweep) return { sweep: false, why: "idle sweep is disabled" };
	if (holding === 0) return { sweep: false, why: "holding nothing" };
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
	// Under `client` the device is deliberately held between streams, so host idleness alone
	// is not enough — the couch has to actually be gone. What this then catches is a hold
	// that outlived its trigger: a release whose ownership no longer matches (the operator
	// changed `bindOn` while a device was held) would otherwise sit there forever.
	if (config.bindOn === "client" && connectedClients > 0) {
		return {
			sweep: false,
			why: `${connectedClients} client(s) still connected`,
		};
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
	connectedClients: number,
): Effect.Effect<void> =>
	Effect.gen(function* () {
		const held = yield* binder.held;
		if (held.length === 0) return;

		const activity = yield* host.request("GET", "/status").pipe(
			Effect.map((raw) => decodeActivity(raw)),
			Effect.map((o) => (o._tag === "Some" ? o.value : undefined)),
			Effect.catch(() => Effect.succeed(undefined)),
		);

		const verdict = shouldSweep(
			config,
			held.length,
			activity,
			connectedClients,
		);
		if (!verdict.sweep) return;

		yield* Effect.logWarning(
			`binder: idle sweep — ${verdict.why}, but ${held.length} binding(s) still held; handing them back`,
		);
		yield* binder.releaseAll("idle sweep");
	});
