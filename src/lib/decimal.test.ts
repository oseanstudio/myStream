import { describe, expect, test } from "bun:test";
import {
	clampDecimal,
	compareDecimal,
	currencyFormat,
	decimalSeparators,
	formatDecimal,
	normalizeDecimal,
	parseDecimal,
} from "./decimal";

const NBSP = "\u00a0";
const NNBSP = "\u202f";
const APOSTROPHE = "\u2019";

describe("decimalSeparators", () => {
	test("reads the marks from the locale", () => {
		expect(decimalSeparators("de-DE")).toEqual({ decimal: ",", group: "." });
		expect(decimalSeparators("en-US")).toEqual({ decimal: ".", group: "," });
		expect(decimalSeparators("fr-FR")).toEqual({ decimal: ",", group: NNBSP });
		// Engines disagree on which apostrophe Swiss grouping is: the typewriter's or the typeset one.
		const swiss = decimalSeparators("de-CH");
		expect(swiss.decimal).toBe(".");
		expect(["'", APOSTROPHE]).toContain(swiss.group);
	});

	test("keeps Latin marks where the locale counts in other digits", () => {
		const { decimal, group } = decimalSeparators("ar-EG");
		expect([".", ","]).toContain(decimal);
		expect(group).not.toBe(decimal);
	});
});

describe("parseDecimal", () => {
	test("nothing typed is null", () => {
		expect(parseDecimal("", "de-DE")).toBeNull();
		expect(parseDecimal("   ", "de-DE")).toBeNull();
		expect(parseDecimal(NBSP, "fr-FR")).toBeNull();
	});

	test("de-DE: comma decimal, dot grouping", () => {
		expect(parseDecimal("1.234,56", "de-DE")).toBe("1234.56");
		expect(parseDecimal("1234,56", "de-DE")).toBe("1234.56");
		expect(parseDecimal("1.234.567,89", "de-DE")).toBe("1234567.89");
		expect(parseDecimal("1.234", "de-DE")).toBe("1234");
		expect(parseDecimal("12.345", "de-DE")).toBe("12345");
		expect(parseDecimal("1,234", "de-DE")).toBe("1.234");
		expect(parseDecimal("0,5", "de-DE")).toBe("0.5");
	});

	test("en-US: dot decimal, comma grouping", () => {
		expect(parseDecimal("1,234.56", "en-US")).toBe("1234.56");
		expect(parseDecimal("1234.56", "en-US")).toBe("1234.56");
		expect(parseDecimal("1,234,567.89", "en-US")).toBe("1234567.89");
		expect(parseDecimal("1,234", "en-US")).toBe("1234");
		expect(parseDecimal("1.234", "en-US")).toBe("1.234");
	});

	test("fr-FR: narrow no-break space grouping, and every other space", () => {
		expect(parseDecimal(`1${NNBSP}234,56`, "fr-FR")).toBe("1234.56");
		expect(parseDecimal(`1${NBSP}234,56`, "fr-FR")).toBe("1234.56");
		expect(parseDecimal("1 234,56", "fr-FR")).toBe("1234.56");
		expect(parseDecimal(`1${NNBSP}234${NNBSP}567`, "fr-FR")).toBe("1234567");
		// The numeric keypad of a French keyboard types a dot.
		expect(parseDecimal("1234.56", "fr-FR")).toBe("1234.56");
		expect(parseDecimal("1.234", "fr-FR")).toBe("1.234");
	});

	test("de-CH: apostrophe grouping, typed or typeset", () => {
		expect(parseDecimal(`1${APOSTROPHE}234.50`, "de-CH")).toBe("1234.5");
		expect(parseDecimal("1'234.50", "de-CH")).toBe("1234.5");
		expect(parseDecimal("1'234'567.05", "de-CH")).toBe("1234567.05");
		expect(parseDecimal("1,5", "de-CH")).toBe("1.5");
	});

	test("takes the other mark where it can only mean one thing", () => {
		// German: a dot that cannot be grouping is the decimal mark.
		expect(parseDecimal("1.5", "de-DE")).toBe("1.5");
		expect(parseDecimal("12.50", "de-DE")).toBe("12.5");
		expect(parseDecimal("0.234", "de-DE")).toBe("0.234");
		expect(parseDecimal("1234.567", "de-DE")).toBe("1234.567");
		expect(parseDecimal("1.2345", "de-DE")).toBe("1.2345");
		// English: likewise the comma.
		expect(parseDecimal("1,5", "en-US")).toBe("1.5");
		expect(parseDecimal("0,25", "en-US")).toBe("0.25");
		// Both marks: whichever is written last is the decimal mark.
		expect(parseDecimal("1,234.56", "de-DE")).toBe("1234.56");
		expect(parseDecimal("1.234,56", "en-US")).toBe("1234.56");
		// A mark written twice groups.
		expect(parseDecimal("1,234,567", "de-DE")).toBe("1234567");
		expect(parseDecimal("1.234.567", "en-US")).toBe("1234567");
		expect(parseDecimal("12,34,567.5", "en-IN")).toBe("1234567.5");
	});

	test("the locale wins where the text could be read both ways", () => {
		expect(parseDecimal("1.234", "de-DE")).toBe("1234");
		expect(parseDecimal("1,234", "en-US")).toBe("1234");
		expect(parseDecimal("999.999", "de-DE")).toBe("999999");
	});

	test("negative numbers", () => {
		expect(parseDecimal("-0,25", "de-DE")).toBe("-0.25");
		expect(parseDecimal("-1.234,56", "de-DE")).toBe("-1234.56");
		expect(parseDecimal("\u22121.234,56", "de-DE")).toBe("-1234.56");
		expect(parseDecimal("- 5", "de-DE")).toBe("-5");
		expect(parseDecimal("1.234,56-", "de-DE")).toBe("-1234.56");
		expect(parseDecimal("+5", "de-DE")).toBe("5");
		expect(parseDecimal("-0", "de-DE")).toBe("0");
		expect(parseDecimal("-0,00", "de-DE")).toBe("0");
	});

	test("refuses a negative number where none is allowed", () => {
		const options = { allowNegative: false };
		expect(parseDecimal("-5", "de-DE", options)).toBe("invalid");
		expect(parseDecimal("5-", "de-DE", options)).toBe("invalid");
		expect(parseDecimal("5", "de-DE", options)).toBe("5");
		// Zero has no sign, and neither has what rounds to it.
		expect(parseDecimal("-0", "de-DE", options)).toBe("0");
		expect(parseDecimal("-0,001", "de-DE", { ...options, scale: 2 })).toBe("0");
	});

	test("leading and trailing marks", () => {
		expect(parseDecimal(",5", "de-DE")).toBe("0.5");
		expect(parseDecimal(".5", "en-US")).toBe("0.5");
		expect(parseDecimal(".5", "de-DE")).toBe("0.5");
		expect(parseDecimal("5,", "de-DE")).toBe("5");
		expect(parseDecimal("5.", "en-US")).toBe("5");
		expect(parseDecimal("-,5", "de-DE")).toBe("-0.5");
		expect(parseDecimal("007,50", "de-DE")).toBe("7.5");
		expect(parseDecimal("0,", "de-DE")).toBe("0");
	});

	test("a currency or percent sign at either end is ignored", () => {
		expect(parseDecimal("1.234,56 €", "de-DE")).toBe("1234.56");
		expect(parseDecimal("$1,234.56", "en-US")).toBe("1234.56");
		expect(parseDecimal("-€5", "de-DE")).toBe("-5");
		expect(parseDecimal("€ -5", "de-DE")).toBe("-5");
		expect(parseDecimal(`19${NBSP}%`, "de-DE")).toBe("19");
		expect(parseDecimal("€", "de-DE")).toBeNull();
	});

	test("refuses what is not a number", () => {
		for (const text of [
			"abc",
			"12a",
			"1e5",
			",",
			".",
			"-",
			"--5",
			"-5-",
			"1,2,3",
			"1.2.3",
			"12.34.56",
			"1.23,4,5",
			"1.23.4,5",
			"1,2.3,4",
			"1..5",
			"5 EUR",
			"(5)",
		]) {
			expect(parseDecimal(text, "de-DE")).toBe("invalid");
		}
		expect(parseDecimal("12.34,5", "de-DE")).toBe("invalid");
		expect(parseDecimal("1234,567.8", "en-US")).toBe("invalid");
	});

	test("rounds half away from zero to the scale", () => {
		const two = { scale: 2 };
		expect(parseDecimal("1,005", "de-DE", two)).toBe("1.01");
		expect(parseDecimal("1,004", "de-DE", two)).toBe("1");
		expect(parseDecimal("-1,005", "de-DE", two)).toBe("-1.01");
		expect(parseDecimal("2,675", "de-DE", two)).toBe("2.68");
		expect(parseDecimal("0,125", "de-DE", two)).toBe("0.13");
		expect(parseDecimal("0,995", "de-DE", two)).toBe("1");
		expect(parseDecimal("9,999", "de-DE", two)).toBe("10");
		expect(parseDecimal("99,995", "de-DE", two)).toBe("100");
		expect(parseDecimal("0,004", "de-DE", two)).toBe("0");
		expect(parseDecimal("1,5", "de-DE", { scale: 0 })).toBe("2");
		expect(parseDecimal("2,5", "de-DE", { scale: 0 })).toBe("3");
		expect(parseDecimal("-2,5", "de-DE", { scale: 0 })).toBe("-3");
		expect(parseDecimal("0,4", "de-DE", { scale: 0 })).toBe("0");
		expect(parseDecimal("9,975", "de-DE", { scale: 3 })).toBe("9.975");
	});

	test("keeps every digit without a scale", () => {
		expect(parseDecimal("0,123456789012345678901234567890", "de-DE")).toBe(
			"0.12345678901234567890123456789",
		);
	});

	test("huge values keep every digit", () => {
		expect(
			parseDecimal("123.456.789.012.345.678.901.234.567.890,12", "de-DE"),
		).toBe("123456789012345678901234567890.12");
		expect(parseDecimal("9007199254740993", "en-US")).toBe("9007199254740993");
		expect(
			parseDecimal("99999999999999999999,995", "de-DE", { scale: 2 }),
		).toBe("100000000000000000000");
		// 0.1 + 0.2 as text, which a float cannot hold.
		expect(parseDecimal("0,30000000000000004", "de-DE", { scale: 17 })).toBe(
			"0.30000000000000004",
		);
	});
});

describe("formatDecimal", () => {
	test("writes the locale's marks", () => {
		expect(formatDecimal("1234.5", "de-DE")).toBe("1.234,5");
		expect(formatDecimal("1234.5", "en-US")).toBe("1,234.5");
		expect(formatDecimal("1234.5", "fr-FR")).toBe(`1${NNBSP}234,5`);
		expect(formatDecimal("1234.5", "de-CH")).toBe(
			`1${decimalSeparators("de-CH").group}234.5`,
		);
		expect(formatDecimal("1234567.5", "en-IN")).toBe("12,34,567.5");
	});

	test("pads to minScale and rounds to scale", () => {
		const money = { scale: 2, minScale: 2 };
		expect(formatDecimal("1234.5", "de-DE", money)).toBe("1.234,50");
		expect(formatDecimal("1234", "de-DE", money)).toBe("1.234,00");
		expect(formatDecimal("0", "de-DE", money)).toBe("0,00");
		expect(formatDecimal("1.005", "de-DE", money)).toBe("1,01");
		expect(formatDecimal("-1.005", "de-DE", money)).toBe("-1,01");
		expect(formatDecimal("0.995", "de-DE", money)).toBe("1,00");
		expect(formatDecimal("9.975", "de-DE", { scale: 3 })).toBe("9,975");
		expect(formatDecimal("19", "de-DE", { scale: 3 })).toBe("19");
		expect(formatDecimal("1.50", "de-DE", { scale: 3 })).toBe("1,5");
		// minScale never exceeds scale.
		expect(formatDecimal("1.5", "de-DE", { scale: 1, minScale: 3 })).toBe(
			"1,5",
		);
		expect(formatDecimal("1.5", "de-DE", { minScale: 3 })).toBe("1,500");
	});

	test("grouping off, for a field being edited", () => {
		expect(formatDecimal("1234567.5", "de-DE", { grouping: false })).toBe(
			"1234567,5",
		);
		expect(
			formatDecimal("1234.5", "fr-FR", { grouping: false, minScale: 2 }),
		).toBe("1234,50");
	});

	test("negative numbers, and no negative zero", () => {
		expect(formatDecimal("-0.25", "de-DE")).toBe("-0,25");
		expect(formatDecimal("-1234.5", "en-US")).toBe("-1,234.5");
		expect(formatDecimal("-0.001", "de-DE", { scale: 2, minScale: 2 })).toBe(
			"0,00",
		);
		expect(formatDecimal("-0", "de-DE")).toBe("0");
	});

	test("huge values keep every digit", () => {
		expect(
			formatDecimal("123456789012345678901234567890.12", "de-DE", {
				scale: 2,
				minScale: 2,
			}),
		).toBe("123.456.789.012.345.678.901.234.567.890,12");
		expect(formatDecimal("9007199254740993", "en-US")).toBe(
			"9,007,199,254,740,993",
		);
	});

	test("nothing, and what is not a decimal string, is the empty string", () => {
		expect(formatDecimal(null, "de-DE")).toBe("");
		expect(formatDecimal(undefined, "de-DE")).toBe("");
		expect(formatDecimal("", "de-DE")).toBe("");
		expect(formatDecimal("abc", "de-DE")).toBe("");
		expect(formatDecimal("1,5", "de-DE")).toBe("");
	});

	test("what it writes, parseDecimal reads back", () => {
		const values = ["0", "0.5", "-0.25", "1234.5", "1234567.89", "-999999.99"];
		for (const locale of [
			"de-DE",
			"en-US",
			"fr-FR",
			"de-CH",
			"en-IN",
			"sv-SE",
			"es-ES",
			"pl-PL",
			"he-IL",
			"ar-EG",
		]) {
			for (const value of values) {
				for (const minScale of [0, 2]) {
					const text = formatDecimal(value, locale, { scale: 2, minScale });
					expect(parseDecimal(text, locale, { scale: 2 })).toBe(value);
				}
			}
		}
	});
});

describe("normalizeDecimal", () => {
	test("gives the canonical form", () => {
		expect(normalizeDecimal("001.50")).toBe("1.5");
		expect(normalizeDecimal("-0.0")).toBe("0");
		expect(normalizeDecimal(".5")).toBe("0.5");
		expect(normalizeDecimal("5.")).toBe("5");
		expect(normalizeDecimal("+7")).toBe("7");
		expect(normalizeDecimal("1.005", 2)).toBe("1.01");
		expect(normalizeDecimal("")).toBeNull();
		expect(normalizeDecimal(".")).toBeNull();
		expect(normalizeDecimal("1,5")).toBeNull();
	});
});

describe("compareDecimal", () => {
	test("orders by value, not by text", () => {
		expect(compareDecimal("2", "10")).toBe(-1);
		expect(compareDecimal("10", "2")).toBe(1);
		expect(compareDecimal("1.5", "1.50")).toBe(0);
		expect(compareDecimal("0", "-0")).toBe(0);
		expect(compareDecimal("1.25", "1.3")).toBe(-1);
		expect(compareDecimal("-2", "-10")).toBe(1);
		expect(compareDecimal("-0.5", "0.25")).toBe(-1);
		expect(compareDecimal("-1.25", "-1.3")).toBe(1);
		expect(
			compareDecimal(
				"123456789012345678901234567890.1",
				"123456789012345678901234567890.09",
			),
		).toBe(1);
	});

	test("throws on what is not a decimal", () => {
		expect(() => compareDecimal("abc", "1")).toThrow(RangeError);
	});
});

describe("clampDecimal", () => {
	test("keeps a value inside its bounds", () => {
		expect(clampDecimal("5", "0", "10")).toBe("5");
		expect(clampDecimal("-5", "0", "10")).toBe("0");
		expect(clampDecimal("15", "0", "10")).toBe("10");
		expect(clampDecimal("15", "0")).toBe("15");
		expect(clampDecimal("-15", undefined, "10")).toBe("-15");
		expect(clampDecimal("100.01", "0", "100.00")).toBe("100");
	});
});

describe("currencyFormat", () => {
	test("puts the sign where the locale does", () => {
		expect(currencyFormat("en-US", "USD")).toEqual({
			scale: 2,
			minScale: 2,
			label: "$",
			before: true,
		});
		expect(currencyFormat("de-DE", "EUR")).toEqual({
			scale: 2,
			minScale: 2,
			label: "\u20ac",
			before: false,
		});
		expect(currencyFormat("fr-FR", "EUR").before).toBe(false);
		expect(currencyFormat("en-US", "EUR").before).toBe(true);
		expect(currencyFormat("de-CH", "CHF").before).toBe(true);
	});

	test("takes the code instead of the sign when asked", () => {
		expect(currencyFormat("en-US", "EUR", "code").label).toBe("EUR");
		expect(currencyFormat("de-DE", "USD", "code")).toMatchObject({
			label: "USD",
			before: false,
		});
	});

	test("reads the fraction digits from the currency", () => {
		expect(currencyFormat("en-US", "JPY")).toMatchObject({
			scale: 0,
			minScale: 0,
		});
		expect(currencyFormat("en-US", "KWD")).toMatchObject({
			scale: 3,
			minScale: 3,
		});
	});

	test("falls back to two digits and the code for an unknown currency", () => {
		expect(currencyFormat("en-US", "not a code")).toEqual({
			scale: 2,
			minScale: 2,
			label: "not a code",
			before: false,
		});
	});
});
