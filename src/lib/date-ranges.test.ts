import { describe, expect, test } from "bun:test";
import {
	formatDateRange,
	isSameRange,
	isValidRange,
	lastMonth,
	lastQuarter,
	lastYear,
	thisMonth,
	thisQuarter,
	thisYear,
} from "./date-ranges";

const NOV_15 = "2026-11-15";

describe("months", () => {
	test("thisMonth is the calendar month", () => {
		expect(thisMonth(NOV_15)).toEqual({ from: "2026-11-01", to: "2026-11-30" });
		expect(thisMonth("2028-02-29")).toEqual({
			from: "2028-02-01",
			to: "2028-02-29",
		});
		expect(thisMonth("2026-02-01")).toEqual({
			from: "2026-02-01",
			to: "2026-02-28",
		});
	});

	test("lastMonth crosses the year", () => {
		expect(lastMonth(NOV_15)).toEqual({ from: "2026-10-01", to: "2026-10-31" });
		expect(lastMonth("2026-01-10")).toEqual({
			from: "2025-12-01",
			to: "2025-12-31",
		});
		expect(lastMonth("2026-03-31")).toEqual({
			from: "2026-02-01",
			to: "2026-02-28",
		});
	});

	test("a fiscal year does not move a month", () => {
		expect(thisMonth(NOV_15, 4)).toEqual(thisMonth(NOV_15));
		expect(lastMonth(NOV_15, 4)).toEqual(lastMonth(NOV_15));
	});
});

describe("quarters", () => {
	test("are the calendar quarters by default", () => {
		expect(thisQuarter(NOV_15)).toEqual({
			from: "2026-10-01",
			to: "2026-12-31",
		});
		expect(lastQuarter(NOV_15)).toEqual({
			from: "2026-07-01",
			to: "2026-09-30",
		});
		expect(thisQuarter("2026-01-01")).toEqual({
			from: "2026-01-01",
			to: "2026-03-31",
		});
		expect(thisQuarter("2026-03-31")).toEqual({
			from: "2026-01-01",
			to: "2026-03-31",
		});
		expect(thisQuarter("2026-04-01")).toEqual({
			from: "2026-04-01",
			to: "2026-06-30",
		});
		expect(lastQuarter("2026-02-10")).toEqual({
			from: "2025-10-01",
			to: "2025-12-31",
		});
	});

	test("stay the calendar quarters for a year starting on a quarter", () => {
		for (const start of [1, 4, 7, 10]) {
			expect(thisQuarter(NOV_15, start)).toEqual(thisQuarter(NOV_15));
			expect(lastQuarter(NOV_15, start)).toEqual(lastQuarter(NOV_15));
		}
	});

	test("count from the fiscal year's first month otherwise", () => {
		// A year from February: Feb–Apr, May–Jul, Aug–Oct, Nov–Jan.
		expect(thisQuarter(NOV_15, 2)).toEqual({
			from: "2026-11-01",
			to: "2027-01-31",
		});
		expect(lastQuarter(NOV_15, 2)).toEqual({
			from: "2026-08-01",
			to: "2026-10-31",
		});
		expect(thisQuarter("2027-01-20", 2)).toEqual({
			from: "2026-11-01",
			to: "2027-01-31",
		});
		expect(thisQuarter("2028-02-29", 12)).toEqual({
			from: "2027-12-01",
			to: "2028-02-29",
		});
	});
});

describe("years", () => {
	test("are the calendar year by default", () => {
		expect(thisYear(NOV_15)).toEqual({ from: "2026-01-01", to: "2026-12-31" });
		expect(lastYear(NOV_15)).toEqual({ from: "2025-01-01", to: "2025-12-31" });
	});

	test("follow the fiscal year start", () => {
		expect(thisYear(NOV_15, 4)).toEqual({
			from: "2026-04-01",
			to: "2027-03-31",
		});
		expect(lastYear(NOV_15, 4)).toEqual({
			from: "2025-04-01",
			to: "2026-03-31",
		});
		// Before the start month, the fiscal year began last calendar year.
		expect(thisYear("2026-02-10", 4)).toEqual({
			from: "2025-04-01",
			to: "2026-03-31",
		});
		expect(thisYear("2026-04-01", 4)).toEqual({
			from: "2026-04-01",
			to: "2027-03-31",
		});
		expect(thisYear("2026-03-31", 4)).toEqual({
			from: "2025-04-01",
			to: "2026-03-31",
		});
		// A year ending on a leap day.
		expect(thisYear("2027-06-01", 3)).toEqual({
			from: "2027-03-01",
			to: "2028-02-29",
		});
		expect(thisYear(NOV_15, 12)).toEqual({
			from: "2025-12-01",
			to: "2026-11-30",
		});
	});

	test("a start month out of range counts as January", () => {
		expect(thisYear(NOV_15, 0)).toEqual(thisYear(NOV_15));
		expect(thisYear(NOV_15, 13)).toEqual(thisYear(NOV_15));
		expect(thisYear(NOV_15, Number.NaN)).toEqual(thisYear(NOV_15));
	});

	test("throws on what is not a date", () => {
		expect(() => thisYear("soon")).toThrow(RangeError);
		expect(() => thisQuarter("2026-02-30")).toThrow(RangeError);
	});
});

describe("ranges", () => {
	test("only a start after the end is invalid", () => {
		expect(isValidRange({ from: "2026-11-30", to: "2026-11-01" })).toBe(false);
		expect(isValidRange({ from: "2026-11-01", to: "2026-11-01" })).toBe(true);
		expect(isValidRange({ from: "2026-11-01", to: null })).toBe(true);
		expect(isValidRange({ from: null, to: "2026-11-01" })).toBe(true);
		expect(isValidRange({ from: null, to: null })).toBe(true);
	});

	test("isSameRange", () => {
		expect(isSameRange(thisMonth(NOV_15), thisMonth("2026-11-01"))).toBe(true);
		expect(isSameRange(thisMonth(NOV_15), lastMonth(NOV_15))).toBe(false);
		expect(
			isSameRange({ from: null, to: null }, { from: null, to: null }),
		).toBe(true);
	});

	test("formatDateRange leaves an open end open", () => {
		expect(formatDateRange(thisMonth(NOV_15), "en-US")).toMatch(
			/^Nov 1\s–\s30, 2026$/,
		);
		expect(formatDateRange({ from: "2026-11-01", to: null }, "en-US")).toBe(
			"Nov 1, 2026 –",
		);
		expect(formatDateRange({ from: null, to: "2026-11-30" }, "de-DE")).toBe(
			"– 30.11.2026",
		);
		expect(formatDateRange({ from: null, to: null }, "en-US")).toBe("");
	});
});
