import { describe, expect, test } from "bun:test";
import type { VhDevice } from "@virtualhere/contract";
import { resolveMatch, ruleApplies } from "../src/domain/match.js";

const devices: VhDevice[] = [
	{ address: "couch-deck.11", name: "DualSense Wireless Controller" },
	{ address: "couch-deck.4", name: "Fanatec CSL DD" },
	{ address: "couch-pc.2", name: "DualSense Edge Wireless Controller" },
];

describe("resolveMatch", () => {
	test("an explicit address resolves to the visible device", () => {
		const r = resolveMatch({ address: "couch-deck.4" }, devices);
		expect(r.kind).toBe("resolved");
	});

	test("an address that is not visible is still usable — the couch may be asleep", () => {
		const r = resolveMatch({ address: "couch-pc.9" }, devices);
		expect(r).toEqual({ kind: "address", address: "couch-pc.9" });
	});

	test("a malformed address is rejected before it can reach the IPC", () => {
		// This is the injection guard: without it, a comma would smuggle a second
		// argument into `USE,<addr>`.
		const r = resolveMatch({ address: "couch-deck.4,EXIT" }, devices);
		expect(r.kind).toBe("invalid");
	});

	test("a name matches case-insensitively on a substring", () => {
		const r = resolveMatch({ name: "fanatec" }, devices);
		expect(r.kind === "resolved" && r.device.address).toBe("couch-deck.4");
	});

	test("an ambiguous name binds nothing rather than guessing", () => {
		const r = resolveMatch({ name: "DualSense" }, devices);
		expect(r.kind).toBe("ambiguous");
		expect(r.kind === "ambiguous" && r.candidates).toHaveLength(2);
	});

	test("a name nothing matches is not-found, not an error", () => {
		expect(resolveMatch({ name: "Thrustmaster" }, devices).kind).toBe(
			"not-found",
		);
	});

	test("an empty match is invalid", () => {
		expect(resolveMatch({}, devices).kind).toBe("invalid");
	});

	test("address wins when both are set", () => {
		const r = resolveMatch(
			{ address: "couch-deck.4", name: "DualSense" },
			devices,
		);
		expect(r.kind === "resolved" && r.device.address).toBe("couch-deck.4");
	});
});

describe("ruleApplies", () => {
	const base = { id: "r", match: { name: "x" }, enabled: true } as const;

	test("a disabled rule never applies", () => {
		expect(ruleApplies({ ...base, enabled: false }, { client: "Couch" })).toBe(
			false,
		);
	});

	test("forClient constrains to one client", () => {
		const rule = { ...base, forClient: "Living Room" };
		expect(ruleApplies(rule, { client: "Living Room" })).toBe(true);
		expect(ruleApplies(rule, { client: "Bedroom" })).toBe(false);
	});

	test("forApp constrains to one app and fails closed when the event carries none", () => {
		const rule = { ...base, forApp: "steam:244210" };
		expect(ruleApplies(rule, { client: "C", app: "steam:244210" })).toBe(true);
		expect(ruleApplies(rule, { client: "C", app: "steam:1" })).toBe(false);
		expect(ruleApplies(rule, { client: "C" })).toBe(false);
	});
});
