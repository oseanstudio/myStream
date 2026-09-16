import { describe, expect, test } from "bun:test";
import {
	quotePosix,
	quoteWindows,
} from "../src/domain/quote.js";

describe("quotePosix", () => {
	test("wraps a plain path in single quotes", () => {
		const r = quotePosix("/roms/snes/Chrono Trigger (USA).sfc");
		expect(r).toEqual({
			ok: true,
			value: "'/roms/snes/Chrono Trigger (USA).sfc'",
		});
	});

	test("escapes embedded single quotes", () => {
		const r = quotePosix("it's a rom.sfc");
		expect(r.ok && r.value).toBe("'it'\\''s a rom.sfc'");
	});

	test("neutralises shell metacharacters (no expansion possible)", () => {
		for (const evil of [
			"$(rm -rf ~).sfc",
			"`id`.sfc",
			"; rm x.sfc",
			"a && b.sfc",
			"$HOME.sfc",
		]) {
			const r = quotePosix(evil);
			expect(r.ok).toBe(true);
			// Everything stays inside a single-quoted literal.
			if (r.ok)
				expect(r.value.startsWith("'") && r.value.endsWith("'")).toBe(true);
		}
	});

	test("rejects a NUL byte", () => {
		expect(quotePosix("a\0b").ok).toBe(false);
	});
});

describe("quoteWindows", () => {
	test("double-quotes a normal path", () => {
		const r = quoteWindows("C:\\Games\\Chrono Trigger (USA).sfc");
		expect(r).toEqual({
			ok: true,
			value: '"C:\\Games\\Chrono Trigger (USA).sfc"',
		});
	});

	test("refuses each cmd.exe metacharacter", () => {
		for (const bad of [
			'a"b',
			"a%b",
			"a!b",
			"a^b",
			"a&b",
			"a|b",
			"a<b",
			"a>b",
		]) {
			expect(quoteWindows(bad).ok).toBe(false);
		}
	});

	test("refuses control characters", () => {
		expect(quoteWindows("a\nb").ok).toBe(false);
		expect(quoteWindows("a\tb").ok).toBe(false);
	});

	test("doubles a trailing backslash run so the closing quote is not escaped", () => {
		const r = quoteWindows("C:\\dir\\");
		expect(r.ok && r.value).toBe('"C:\\dir\\\\"');
	});
});
