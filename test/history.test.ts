import { describe, expect, test } from "bun:test";
import {
	duration,
	EMPTY,
	finish,
	type History,
	lines,
	parse,
	reconcile,
	setRecording,
	start,
	when,
} from "../src/history.js";

const MIN = 60_000;
const play = (device: string, startMs: number, fingerprint = device) => ({
	title: "Hades",
	fingerprint,
	device,
	startMs,
	seenMs: startMs,
});

describe("plays", () => {
	test("a play counts on exit, per device", () => {
		let h: History = EMPTY;
		h = start(h, "steam:1145360", play("TV", 0));
		h = finish(h, "steam:1145360", 90 * MIN);
		h = start(h, "steam:1145360", play("Deck", 100 * MIN));
		h = finish(h, "steam:1145360", 130 * MIN);
		const g = h.games["steam:1145360"];
		expect(g?.totalMs).toBe(120 * MIN);
		expect(g?.plays).toBe(2);
		expect(g?.lastDevice).toBe("Deck");
		expect(g?.devices.TV?.ms).toBe(90 * MIN);
		expect(h.open).toEqual({});
	});

	test("a launch under a minute is not a play", () => {
		const h = finish(start(EMPTY, "a", play("TV", 0)), "a", 30_000);
		expect(h.games).toEqual({});
		expect(h.open).toEqual({});
	});

	test("a second running event keeps the first start", () => {
		const h = start(start(EMPTY, "a", play("TV", 0)), "a", play("TV", 5 * MIN));
		expect(h.open.a?.startMs).toBe(0);
	});

	test("an exit without a play changes nothing", () => {
		expect(finish(EMPTY, "a", 10)).toBe(EMPTY);
	});
});

describe("reconcile", () => {
	test("a listed game is seen now; a vanished one ends when last seen", () => {
		let h = start(EMPTY, "a", play("TV", 0));
		h = start(h, "b", play("Deck", 0));
		h = reconcile(h, new Set(["a", "b"]), 10 * MIN);
		h = reconcile(h, new Set(["a"]), 11 * MIN);
		expect(h.open.a?.seenMs).toBe(11 * MIN);
		expect(h.open.b).toBeUndefined();
		expect(h.games.b?.totalMs).toBe(10 * MIN);
	});
});

describe("recording off", () => {
	test("drops the open play, keeps totals, ignores new plays", () => {
		let h = finish(start(EMPTY, "a", play("TV", 0)), "a", 5 * MIN);
		h = start(h, "a", play("TV", 10 * MIN));
		h = setRecording(h, "a", false);
		expect(h.open.a).toBeUndefined();
		expect(h.games.a?.totalMs).toBe(5 * MIN);
		expect(start(h, "a", play("TV", 20 * MIN))).toBe(h);
		expect(setRecording(h, "a", true).off).toEqual([]);
	});
});

describe("text", () => {
	test("durations", () => {
		expect(duration(10_000)).toBe("1 min");
		expect(duration(42 * MIN)).toBe("42 min");
		expect(duration(180 * MIN)).toBe("3 h");
		expect(duration(860 * MIN)).toBe("14 h 20 min");
	});

	test("days", () => {
		const now = new Date(2026, 8, 27, 20, 0).getTime();
		expect(when(new Date(2026, 8, 27, 1, 0).getTime(), now)).toBe("today");
		expect(when(new Date(2026, 8, 26, 23, 0).getTime(), now)).toBe("yesterday");
		expect(when(new Date(2026, 8, 20).getTime(), now)).toBe("on 20 Sep");
		expect(when(new Date(2025, 8, 20).getTime(), now)).toBe("on 20 Sep 2025");
	});

	test("the tab: now playing, totals, last play, then devices", () => {
		const now = new Date(2026, 8, 27, 20, 0).getTime();
		const t0 = new Date(2026, 8, 26, 18, 0).getTime();
		let h = finish(start(EMPTY, "a", play("TV", t0)), "a", t0 + 65 * MIN);
		h = finish(
			start(h, "a", play("Deck", t0 + 2 * 60 * MIN)),
			"a",
			t0 + 3 * 60 * MIN,
		);
		h = start(h, "a", play("TV", now - 20 * MIN));
		expect(lines(h, "a", now).map((l) => l.text)).toEqual([
			"Playing now on TV, for 20 min so far.",
			"Played 2 h 5 min over 2 sessions.",
			"Last played yesterday on Deck, for 1 h.",
			"TV: 1 h 5 min",
			"Deck: 1 h",
		]);
		expect(lines(EMPTY, "a", now)).toEqual([]);
	});

	test("a damaged file's missing parts read as empty", () => {
		expect(parse('{"games":{}}')).toEqual(EMPTY);
	});
});
