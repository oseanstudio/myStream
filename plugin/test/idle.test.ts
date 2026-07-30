// The idle sweep's decision (design §8, layer 4). This is the one rule that can take a
// device away from a session that is still running, so it fails closed everywhere.
import { describe, expect, test } from "bun:test";
import type { Config } from "@virtualhere/contract";
import { resolveConfig } from "@virtualhere/contract";
import { type HostActivity, shouldSweep } from "../src/services/idle.js";

const config = (over: Record<string, unknown> = {}): Config =>
	resolveConfig({ rules: [{ id: "pad", match: { name: "x" } }], ...over });

const idle: HostActivity = { video_streaming: false, active_sessions: 0 };
const streaming: HostActivity = { video_streaming: true, active_sessions: 1 };

/** No client connected — the common case for the stream/session triggers. */
const NONE = 0;

describe("shouldSweep", () => {
	test("sweeps when holding while nothing streams and no session is live", () => {
		expect(shouldSweep(config(), 1, idle, NONE).sweep).toBe(true);
	});

	test("never sweeps while a stream is running", () => {
		expect(shouldSweep(config(), 1, streaming, NONE).sweep).toBe(false);
	});

	test("never sweeps while a session is live but video is paused", () => {
		// A session between streams (client in the library) still owns the device.
		expect(
			shouldSweep(
				config(),
				1,
				{ video_streaming: false, active_sessions: 1 },
				NONE,
			).sweep,
		).toBe(false);
	});

	test("never sweeps when holding nothing", () => {
		expect(shouldSweep(config(), 0, idle, NONE).sweep).toBe(false);
	});

	test("respects the config switch", () => {
		expect(shouldSweep(config({ idleSweep: false }), 1, idle, NONE).sweep).toBe(
			false,
		);
	});

	test("a host we cannot read is NOT evidence of idleness", () => {
		// Failing open here would hand a device back mid-session every time the host's
		// status endpoint hiccupped.
		expect(shouldSweep(config(), 1, undefined, NONE).sweep).toBe(false);
	});

	test("both signals must be idle, whatever the trigger", () => {
		// Contradictory host state (video up, zero sessions) must not sweep either — this
		// is a backstop, so it fails closed rather than reasoning about which field to
		// trust.
		const c = config({ bindOn: "session" });
		expect(
			shouldSweep(c, 1, { video_streaming: true, active_sessions: 0 }, NONE)
				.sweep,
		).toBe(false);
		expect(
			shouldSweep(c, 1, { video_streaming: false, active_sessions: 2 }, NONE)
				.sweep,
		).toBe(false);
		expect(shouldSweep(c, 1, idle, NONE).sweep).toBe(true);
	});
});

describe("shouldSweep — bindOn=client", () => {
	const client = config({ bindOn: "client" });

	test("holds while a couch is still connected, even with nothing streaming", () => {
		// This is the whole point of the mode: the device stays with the host between
		// streams. Sweeping here would break it.
		const verdict = shouldSweep(client, 1, idle, 1);
		expect(verdict.sweep).toBe(false);
		expect(verdict.why).toContain("still connected");
	});

	test("sweeps once the last couch has gone", () => {
		// What this catches in practice is a hold that outlived its trigger — e.g. the
		// operator switched bindOn while a device was held, so the disconnect no longer
		// matched the binding's owner and nothing released it.
		expect(shouldSweep(client, 1, idle, 0).sweep).toBe(true);
	});

	test("a live session still wins over a zero client count", () => {
		// Belt and braces: if our own bookkeeping ever disagreed with the host, the host's
		// "something is running" is the one we obey.
		expect(shouldSweep(client, 1, streaming, 0).sweep).toBe(false);
	});
});
