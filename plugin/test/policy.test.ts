// The ownership rules from design §7 — the ones that decide whether the couch gets its
// device back, and whether it gets somebody else's.
import { describe, expect, test } from "bun:test";
import type { Config, Held } from "@virtualhere/contract";
import { resolveConfig } from "@virtualhere/contract";
import { intentsFor } from "../src/domain/policy.js";

const config = (over: Record<string, unknown> = {}): Config =>
	resolveConfig({
		rules: [{ id: "pad", match: { name: "DualSense" } }],
		...over,
	});

const heldPad = (over: Partial<Held> = {}): Held => ({
	ruleId: "pad",
	address: "couch-deck.11",
	owner: { trigger: "stream", client: "Living Room" },
	boundAtMs: 0,
	...over,
});

describe("intentsFor — binding", () => {
	test("the default trigger binds on stream.started", () => {
		const intents = intentsFor(config(), [], {
			kind: "stream.started",
			client: "Living Room",
		});
		expect(intents).toHaveLength(1);
		expect(intents[0]?.kind).toBe("bind");
	});

	test("a non-matching trigger is ignored", () => {
		// bindOn defaults to "stream", so a session event must do nothing.
		expect(
			intentsFor(config(), [], {
				kind: "session.started",
				client: "Living Room",
				sessionId: 1,
			}),
		).toEqual([]);
	});

	test("a rule already held is not re-bound", () => {
		expect(
			intentsFor(config(), [heldPad()], {
				kind: "stream.started",
				client: "Living Room",
			}),
		).toEqual([]);
	});

	test("forClient keeps one couch's rule off another couch's stream", () => {
		const c = config({
			rules: [
				{ id: "pad", match: { name: "DualSense" }, forClient: "Living Room" },
			],
		});
		expect(
			intentsFor(c, [], { kind: "stream.started", client: "Bedroom" }),
		).toEqual([]);
	});
});

describe("intentsFor — release ownership", () => {
	test("the owning client's stream stopping releases", () => {
		const intents = intentsFor(config(), [heldPad()], {
			kind: "stream.stopped",
			client: "Living Room",
		});
		expect(intents).toHaveLength(1);
		expect(intents[0]?.kind).toBe("release");
	});

	test("ANOTHER client's stream stopping must not hand back our device", () => {
		// This is the multi-session invariant: one physical device, two couches streaming.
		expect(
			intentsFor(config(), [heldPad()], {
				kind: "stream.stopped",
				client: "Bedroom",
			}),
		).toEqual([]);
	});

	test("under bindOn=session, a different session id from the same client does not release", () => {
		const c = config({
			bindOn: "session",
			rules: [{ id: "pad", match: { name: "DualSense" } }],
		});
		const held = heldPad({
			owner: { trigger: "session", client: "Living Room", sessionId: 7 },
		});
		expect(
			intentsFor(c, [held], {
				kind: "session.ended",
				client: "Living Room",
				sessionId: 8,
			}),
		).toEqual([]);
		expect(
			intentsFor(c, [held], {
				kind: "session.ended",
				client: "Living Room",
				sessionId: 7,
			}),
		).toHaveLength(1);
	});

	test("a binding taken under one trigger is not released by another trigger's end", () => {
		// Config changed from client→stream while a binding was held: the stale binding
		// must not be released by the wrong event, it is the idle sweep's job.
		const held = heldPad({
			owner: { trigger: "client", client: "Living Room" },
		});
		expect(
			intentsFor(config(), [held], {
				kind: "stream.stopped",
				client: "Living Room",
			}),
		).toEqual([]);
	});
});
