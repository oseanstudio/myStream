import { describe, expect, test } from "bun:test";
import {
	convertPeriod,
	formatPeriod,
	parsePeriod,
	periodOf,
	periodRange,
	stepPeriod,
	toPeriod,
} from "./periods";

describe("parsePeriod", () => {
	test("reads the three shapes", () => {
		expect(parsePeriod("2026-12")).toEqual({
			kind: "month",
			year: 2026,
			month: 12,
		});
		expect(parsePeriod("2026-Q4")).toEqual({
			kind: "quarter",
			year: 2026,
			quarter: 4,
		});
		expect(parsePeriod("2026")).toEqual({ kind: "year", year: 2026 });
	});

	test("refuses anything else", () => {
		for (const text of [
			"",
			"26",
			"2026-13",
			"2026-00",
			"2026-1",
			"2026-Q5",
			"2026-Q0",
			"2026-q4",
			"2026Q4",
			"2026-12-01",
			"Q4 2026",
			"0000",
			"0000-01",
		]) {
			expect(parsePeriod(text)).toBeNull();
		}
	});

	test("toPeriod writes them back", () => {
		for (const period of ["2026-01", "2026-12", "2026-Q1", "2026-Q4", "2026"]) {
			const parsed = parsePeriod(period);
			expect(parsed && toPeriod(parsed)).toBe(period);
		}
	});
});

describe("formatPeriod", () => {
	test("names months and years through Intl", () => {
		expect(formatPeriod("2026-12", "en-US")).toBe("December 2026");
		expect(formatPeriod("2026-12", "de-DE")).toBe("Dezember 2026");
		expect(formatPeriod("2026-03", "fr-FR")).toBe("mars 2026");
		expect(formatPeriod("2026-12", "en-US", { month: "short" })).toBe(
			"Dec 2026",
		);
		expect(formatPeriod("2026", "en-US")).toBe("2026");
		expect(formatPeriod("2026", "de-DE")).toBe("2026");
	});

	test("quarters are Q1 to Q4 unless the caller names them", () => {
		expect(formatPeriod("2026-Q4", "en-US")).toBe("Q4 2026");
		expect(formatPeriod("2026-Q1", "de-DE")).toBe("Q1 2026");
		expect(
			formatPeriod("2026-Q4", "de-DE", {
				quarterLabel: (n) => `${n}. Quartal`,
			}),
		).toBe("4. Quartal 2026");
	});

	test("throws on what is not a period", () => {
		expect(() => formatPeriod("2026-13", "en-US")).toThrow(RangeError);
	});
});

describe("periodRange", () => {
	test("months", () => {
		expect(periodRange("2026-12")).toEqual({
			from: "2026-12-01",
			to: "2026-12-31",
		});
		expect(periodRange("2026-02")).toEqual({
			from: "2026-02-01",
			to: "2026-02-28",
		});
		expect(periodRange("2028-02")).toEqual({
			from: "2028-02-01",
			to: "2028-02-29",
		});
	});

	test("quarters", () => {
		expect(periodRange("2026-Q1")).toEqual({
			from: "2026-01-01",
			to: "2026-03-31",
		});
		expect(periodRange("2026-Q2")).toEqual({
			from: "2026-04-01",
			to: "2026-06-30",
		});
		expect(periodRange("2026-Q3")).toEqual({
			from: "2026-07-01",
			to: "2026-09-30",
		});
		expect(periodRange("2026-Q4")).toEqual({
			from: "2026-10-01",
			to: "2026-12-31",
		});
	});

	test("years", () => {
		expect(periodRange("2026")).toEqual({
			from: "2026-01-01",
			to: "2026-12-31",
		});
	});
});

describe("stepPeriod", () => {
	test("steps by its own kind", () => {
		expect(stepPeriod("2026-11", 1)).toBe("2026-12");
		expect(stepPeriod("2026-11", -1)).toBe("2026-10");
		expect(stepPeriod("2026-Q2", 1)).toBe("2026-Q3");
		expect(stepPeriod("2026-Q2", -1)).toBe("2026-Q1");
		expect(stepPeriod("2026", 1)).toBe("2027");
		expect(stepPeriod("2026", -1)).toBe("2025");
	});

	test("crosses the year", () => {
		expect(stepPeriod("2026-12", 1)).toBe("2027-01");
		expect(stepPeriod("2026-01", -1)).toBe("2025-12");
		expect(stepPeriod("2026-Q4", 1)).toBe("2027-Q1");
		expect(stepPeriod("2026-Q1", -1)).toBe("2025-Q4");
		expect(stepPeriod("2026-06", 18)).toBe("2027-12");
		expect(stepPeriod("2026-06", -18)).toBe("2024-12");
		expect(stepPeriod("2026-Q3", -7)).toBe("2024-Q4");
		expect(stepPeriod("2026-12", 0)).toBe("2026-12");
	});
});

describe("periodOf", () => {
	test("the period a day falls in", () => {
		expect(periodOf("2026-12-19", "month")).toBe("2026-12");
		expect(periodOf("2026-12-19", "quarter")).toBe("2026-Q4");
		expect(periodOf("2026-12-19", "year")).toBe("2026");
		expect(periodOf("2026-01-01", "quarter")).toBe("2026-Q1");
		expect(periodOf("2026-03-31", "quarter")).toBe("2026-Q1");
		expect(periodOf("2026-04-01", "quarter")).toBe("2026-Q2");
		expect(periodOf("2026-09-30", "quarter")).toBe("2026-Q3");
		expect(periodOf("2026-10-01", "quarter")).toBe("2026-Q4");
	});

	test("a period's range lies in the period", () => {
		for (const period of ["2026-02", "2028-02", "2026-Q3", "2026"]) {
			const kind = parsePeriod(period)?.kind ?? "month";
			const { from, to } = periodRange(period);
			expect(periodOf(from, kind)).toBe(period);
			expect(periodOf(to, kind)).toBe(period);
		}
	});

	test("throws on what is not a date", () => {
		expect(() => periodOf("2026-02-30", "month")).toThrow(RangeError);
	});
});

describe("convertPeriod", () => {
	test("keeps the start of the stretch", () => {
		expect(convertPeriod("2026-Q4", "month")).toBe("2026-10");
		expect(convertPeriod("2026-11", "quarter")).toBe("2026-Q4");
		expect(convertPeriod("2026-11", "year")).toBe("2026");
		expect(convertPeriod("2026", "quarter")).toBe("2026-Q1");
		expect(convertPeriod("2026", "month")).toBe("2026-01");
	});
});
