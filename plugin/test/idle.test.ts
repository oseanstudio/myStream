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

describe("shouldSweep", () => {
	test("sweeps when holding while nothing streams and no session is live", () => {
		expect(shouldSweep(config(), 1, idle).sweep).toBe(true);
	});

	test("never sweeps while a stream is running", () => {
		expect(shouldSweep(config(), 1, streaming).sweep).toBe(false);
	});

	test("never sweeps while a session is live but video is paused", () => {
		// A session between streams (client in the library) still owns the device.
		expect(
			shouldSweep(config(), 1, { video_streaming: false, active_sessions: 1 })
				.sweep,
		).toBe(false);
	});

	test("never sweeps when holding nothing", () => {
		expect(shouldSweep(config(), 0, idle).sweep).toBe(false);
	});

	test("respects the config switch", () => {
		expect(shouldSweep(config({ idleSweep: false }), 1, idle).sweep).toBe(
			false,
		);
	});

	test("a host we cannot read is NOT evidence of idleness", () => {
		// Failing open here would hand a device back mid-session every time the host's
		// status endpoint hiccupped.
		expect(shouldSweep(config(), 1, undefined).sweep).toBe(false);
	});

	test("bindOn=client never sweeps, because the host has no connected-client signal", () => {
		// RuntimeStatus reports PAIRED clients, not connected ones — so an idle-looking
		// host is indistinguishable from a couch sitting in its library. Sweeping there
		// would break exactly what that mode promises.
		const verdict = shouldSweep(config({ bindOn: "client" }), 1, idle);
		expect(verdict.sweep).toBe(false);
		expect(verdict.why).toContain("no idle signal");
	});

	test("both signals must be idle, whatever the trigger", () => {
		// Contradictory host state (video up, zero sessions) must not sweep either — this
		// is a backstop, so it fails closed rather than reasoning about which field to
		// trust.
		const c = config({ bindOn: "session" });
		expect(
			shouldSweep(c, 1, { video_streaming: true, active_sessions: 0 }).sweep,
		).toBe(false);
		expect(
			shouldSweep(c, 1, { video_streaming: false, active_sessions: 2 }).sweep,
		).toBe(false);
		expect(shouldSweep(c, 1, idle).sweep).toBe(true);
	});
});
