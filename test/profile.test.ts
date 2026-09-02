import { describe, expect, test } from "bun:test";
import {
	capFor,
	parseRefresh,
	readFramerate,
	UNCAPPED,
	writeFramerate,
} from "../src/profile.js";

const GLOBAL =
	"[Framerate]\r\nLimit=0\r\nLimitDenominator=1\r\nSyncHotkeys=1\r\n\r\n[OSD]\r\nEnableOSD=1\r\n";

describe("parseRefresh", () => {
	test("reads the Hz off a wire mode", () => {
		expect(parseRefresh("3840x2160@120")).toBe(120);
		expect(parseRefresh("1280x720@59.94")).toBe(59.94);
	});
	test("rejects a mode without one", () => {
		expect(parseRefresh("3840x2160")).toBeUndefined();
		expect(parseRefresh("x@0")).toBeUndefined();
	});
});

describe("capFor", () => {
	test("integer caps stay whole, fractional ones go over 1000", () => {
		expect(capFor(60, 0)).toEqual({ limit: 60, denominator: 1 });
		expect(capFor(60, -0.01)).toEqual({ limit: 59990, denominator: 1000 });
	});
	test("an offset that eats the whole refresh means no cap, not a negative one", () => {
		expect(capFor(60, -100)).toEqual(UNCAPPED);
	});
});

describe("readFramerate", () => {
	test("reads only the [Framerate] keys, whatever their case", () => {
		expect(
			readFramerate("[framerate]\nLIMIT=5999\nlimitdenominator=100\n"),
		).toEqual({
			limit: 5999,
			denominator: 100,
		});
	});
	test("a profile without the section is uncapped", () => {
		expect(readFramerate("[OSD]\nLimit=99\n")).toEqual(UNCAPPED);
		expect(readFramerate("")).toEqual(UNCAPPED);
	});
});

describe("writeFramerate", () => {
	test("replaces the two keys and nothing else, CRLF intact", () => {
		const out = writeFramerate(GLOBAL, { limit: 60, denominator: 1 });
		expect(out).toBe(
			"[Framerate]\r\nLimit=60\r\nLimitDenominator=1\r\nSyncHotkeys=1\r\n\r\n[OSD]\r\nEnableOSD=1\r\n",
		);
	});
	test("round-trips: writing what was read changes nothing", () => {
		expect(writeFramerate(GLOBAL, readFramerate(GLOBAL))).toBe(GLOBAL);
	});
	test("adds a missing key inside the section, before the next one", () => {
		const out = writeFramerate("[Framerate]\nLimit=0\n[OSD]\n", {
			limit: 90,
			denominator: 1,
		});
		expect(out).toBe("[Framerate]\nLimit=90\nLimitDenominator=1\n[OSD]\n");
	});
	test("adds the section to a profile that lacks it", () => {
		expect(
			writeFramerate("[OSD]\nEnableOSD=1", { limit: 60, denominator: 1 }),
		).toBe("[OSD]\nEnableOSD=1\n[Framerate]\nLimit=60\nLimitDenominator=1");
		expect(writeFramerate("", { limit: 60, denominator: 1 })).toBe(
			"[Framerate]\nLimit=60\nLimitDenominator=1\n",
		);
	});
	test("a cap and its restore return the original bytes", () => {
		const capped = writeFramerate(GLOBAL, { limit: 120, denominator: 1 });
		expect(writeFramerate(capped, readFramerate(GLOBAL))).toBe(GLOBAL);
	});
});
