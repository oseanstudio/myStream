import { afterEach, describe, expect, test } from "bun:test";
import {
	addDays,
	addMonths,
	addYears,
	clampDate,
	compareDates,
	dateFieldOrder,
	daysBetween,
	daysInMonth,
	endOfMonth,
	endOfWeek,
	formatDate,
	formatDateSpan,
	formatTypedDate,
	isAfter,
	isBefore,
	isIsoDate,
	isLeapYear,
	isSameDay,
	isWithin,
	maxDate,
	minDate,
	parseIsoDate,
	parseTypedDate,
	startOfMonth,
	startOfWeek,
	todayIso,
	toIsoDate,
	weekday,
	weekStartsOn,
} from "./dates";

describe("leap years and month lengths", () => {
	test("isLeapYear", () => {
		expect(isLeapYear(2024)).toBe(true);
		expect(isLeapYear(2028)).toBe(true);
		expect(isLeapYear(2026)).toBe(false);
		expect(isLeapYear(1900)).toBe(false);
		expect(isLeapYear(2100)).toBe(false);
		expect(isLeapYear(2000)).toBe(true);
	});

	test("daysInMonth", () => {
		expect(daysInMonth(2026, 1)).toBe(31);
		expect(daysInMonth(2026, 2)).toBe(28);
		expect(daysInMonth(2028, 2)).toBe(29);
		expect(daysInMonth(1900, 2)).toBe(28);
		expect(daysInMonth(2000, 2)).toBe(29);
		expect(daysInMonth(2026, 4)).toBe(30);
		expect(daysInMonth(2026, 12)).toBe(31);
		expect(
			Array.from({ length: 12 }, (_, i) => daysInMonth(2026, i + 1)),
		).toEqual([31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]);
	});
});

describe("ISO dates", () => {
	test("parseIsoDate reads real calendar dates only", () => {
		expect(parseIsoDate("2026-12-31")).toEqual({
			year: 2026,
			month: 12,
			day: 31,
		});
		expect(parseIsoDate("2028-02-29")).toEqual({
			year: 2028,
			month: 2,
			day: 29,
		});
		for (const text of [
			"2026-02-29",
			"2026-13-01",
			"2026-00-10",
			"2026-04-31",
			"2026-1-5",
			"26-01-05",
			"2026-01-05T00:00:00Z",
			"0000-01-01",
			"",
			"soon",
		]) {
			expect(parseIsoDate(text)).toBeNull();
		}
	});

	test("isIsoDate", () => {
		expect(isIsoDate("2026-12-31")).toBe(true);
		expect(isIsoDate("2026-02-30")).toBe(false);
		expect(isIsoDate(null)).toBe(false);
		expect(isIsoDate(20261231)).toBe(false);
	});

	test("toIsoDate pads", () => {
		expect(toIsoDate(2026, 3, 4)).toBe("2026-03-04");
		expect(toIsoDate(987, 12, 31)).toBe("0987-12-31");
	});
});

describe("adding and subtracting", () => {
	test("addDays crosses months, years and leap days", () => {
		expect(addDays("2026-12-06", 1)).toBe("2026-12-07");
		expect(addDays("2026-12-06", -6)).toBe("2026-11-30");
		expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
		expect(addDays("2027-01-01", -1)).toBe("2026-12-31");
		expect(addDays("2028-02-28", 1)).toBe("2028-02-29");
		expect(addDays("2028-02-28", 2)).toBe("2028-03-01");
		expect(addDays("2026-02-28", 1)).toBe("2026-03-01");
		expect(addDays("2026-12-06", 30)).toBe("2027-01-05");
		expect(addDays("2026-12-06", 0)).toBe("2026-12-06");
		expect(addDays("2026-01-01", 365)).toBe("2027-01-01");
		expect(addDays("2028-01-01", 366)).toBe("2029-01-01");
		expect(addDays("2000-03-01", -1)).toBe("2000-02-29");
		expect(addDays("1900-03-01", -1)).toBe("1900-02-28");
	});

	test("addDays agrees with the engine's calendar across four centuries", () => {
		let iso = "1899-12-25";
		const date = new Date(Date.UTC(1899, 11, 25));
		for (let i = 0; i < 2000; i++) {
			expect(iso).toBe(date.toISOString().slice(0, 10));
			expect(weekday(iso)).toBe(date.getUTCDay());
			iso = addDays(iso, 73);
			date.setUTCDate(date.getUTCDate() + 73);
		}
	});

	test("no day is lost where clocks change", () => {
		// The nights Europe and the US change their clocks.
		expect(addDays("2026-03-28", 1)).toBe("2026-03-29");
		expect(addDays("2026-03-29", 1)).toBe("2026-03-30");
		expect(addDays("2026-10-25", 1)).toBe("2026-10-26");
		expect(addDays("2026-03-08", 1)).toBe("2026-03-09");
		expect(addDays("2026-11-01", 1)).toBe("2026-11-02");
	});

	test("addMonths keeps the day where the month has it", () => {
		expect(addMonths("2026-01-31", 1)).toBe("2026-02-28");
		expect(addMonths("2028-01-31", 1)).toBe("2028-02-29");
		expect(addMonths("2026-12-15", 1)).toBe("2027-01-15");
		expect(addMonths("2026-01-15", -1)).toBe("2025-12-15");
		expect(addMonths("2026-06-30", 12)).toBe("2027-06-30");
		expect(addMonths("2026-03-31", -1)).toBe("2026-02-28");
		expect(addMonths("2026-05-31", 1)).toBe("2026-06-30");
		expect(addMonths("2026-01-15", -13)).toBe("2024-12-15");
		expect(addMonths("2026-12-31", 14)).toBe("2028-02-29");
		expect(addMonths("2026-07-04", 0)).toBe("2026-07-04");
	});

	test("addYears lands a leap day on the 28th", () => {
		expect(addYears("2028-02-29", 1)).toBe("2029-02-28");
		expect(addYears("2028-02-29", 4)).toBe("2032-02-29");
		expect(addYears("2026-12-06", -1)).toBe("2025-12-06");
	});

	test("daysBetween", () => {
		expect(daysBetween("2026-12-06", "2026-12-06")).toBe(0);
		expect(daysBetween("2026-12-06", "2027-01-05")).toBe(30);
		expect(daysBetween("2027-01-05", "2026-12-06")).toBe(-30);
		expect(daysBetween("2028-01-01", "2029-01-01")).toBe(366);
		expect(daysBetween("1970-01-01", "2026-12-19")).toBe(20806);
	});

	test("throws on what is not a date", () => {
		expect(() => addDays("2026-02-30", 1)).toThrow(RangeError);
		expect(() => addMonths("soon", 1)).toThrow(RangeError);
		expect(() => weekday("")).toThrow(RangeError);
	});
});

describe("weekdays and weeks", () => {
	test("weekday counts from Sunday", () => {
		expect(weekday("1970-01-01")).toBe(4);
		expect(weekday("2026-12-19")).toBe(6);
		expect(weekday("2026-12-20")).toBe(0);
		expect(weekday("2026-12-21")).toBe(1);
		expect(weekday("2000-02-29")).toBe(2);
		expect(weekday("1969-12-31")).toBe(3);
		expect(weekday("1900-01-01")).toBe(1);
	});

	test("startOfWeek and endOfWeek follow the first day given", () => {
		// 15 November 2026 is a Sunday.
		expect(startOfWeek("2026-11-15", 1)).toBe("2026-11-09");
		expect(endOfWeek("2026-11-15", 1)).toBe("2026-11-15");
		expect(startOfWeek("2026-11-15", 0)).toBe("2026-11-15");
		expect(endOfWeek("2026-11-15", 0)).toBe("2026-11-21");
		expect(startOfWeek("2026-11-15", 6)).toBe("2026-11-14");
		expect(startOfWeek("2027-01-01", 1)).toBe("2026-12-28");
	});

	test("weekStartsOn reads the locale", () => {
		expect(weekStartsOn("de-DE")).toBe(1);
		expect(weekStartsOn("fr-FR")).toBe(1);
		expect(weekStartsOn("en-GB")).toBe(1);
		expect(weekStartsOn("en-US")).toBe(0);
	});

	describe("without week data", () => {
		const intl = Intl as { Locale: typeof Intl.Locale };
		const original = intl.Locale;
		afterEach(() => {
			intl.Locale = original;
		});

		test("Monday, or Sunday for en-US", () => {
			// An engine whose locales carry no week data.
			intl.Locale = class {
				region: string | undefined;
				constructor(tag: string) {
					this.region = new original(tag).region;
				}
				maximize() {
					return this;
				}
			} as unknown as typeof Intl.Locale;
			expect(weekStartsOn("en-US")).toBe(0);
			expect(weekStartsOn("de-DE")).toBe(1);
			expect(weekStartsOn("fr-FR")).toBe(1);
			expect(weekStartsOn("tr-TR")).toBe(1);
		});

		test("Monday for a locale the engine refuses", () => {
			expect(weekStartsOn("not a locale")).toBe(1);
		});
	});
});

describe("comparisons", () => {
	test("compareDates and friends", () => {
		expect(compareDates("2026-12-06", "2026-12-07")).toBe(-1);
		expect(compareDates("2026-12-07", "2026-12-06")).toBe(1);
		expect(compareDates("2026-12-06", "2026-12-06")).toBe(0);
		expect(compareDates("2025-12-31", "2026-01-01")).toBe(-1);
		expect(isBefore("2026-01-31", "2026-02-01")).toBe(true);
		expect(isBefore("2026-02-01", "2026-02-01")).toBe(false);
		expect(isAfter("2026-02-02", "2026-02-01")).toBe(true);
		expect(isSameDay("2026-02-01", "2026-02-01")).toBe(true);
		expect(minDate("2026-02-02", "2026-02-01")).toBe("2026-02-01");
		expect(maxDate("2026-02-02", "2026-02-01")).toBe("2026-02-02");
	});

	test("isWithin and clampDate treat an absent bound as open", () => {
		expect(isWithin("2026-06-15", "2026-01-01", "2026-12-31")).toBe(true);
		expect(isWithin("2026-01-01", "2026-01-01", "2026-12-31")).toBe(true);
		expect(isWithin("2026-12-31", "2026-01-01", "2026-12-31")).toBe(true);
		expect(isWithin("2025-12-31", "2026-01-01", "2026-12-31")).toBe(false);
		expect(isWithin("2027-01-01", "2026-01-01", "2026-12-31")).toBe(false);
		expect(isWithin("2027-01-01", "2026-01-01")).toBe(true);
		expect(isWithin("2020-01-01", null, "2026-12-31")).toBe(true);
		expect(clampDate("2025-06-01", "2026-01-01", "2026-12-31")).toBe(
			"2026-01-01",
		);
		expect(clampDate("2027-06-01", "2026-01-01", "2026-12-31")).toBe(
			"2026-12-31",
		);
		expect(clampDate("2026-06-01", "2026-01-01", "2026-12-31")).toBe(
			"2026-06-01",
		);
		expect(clampDate("2026-06-01")).toBe("2026-06-01");
	});

	test("startOfMonth and endOfMonth", () => {
		expect(startOfMonth("2026-12-19")).toBe("2026-12-01");
		expect(endOfMonth("2026-12-19")).toBe("2026-12-31");
		expect(endOfMonth("2026-02-10")).toBe("2026-02-28");
		expect(endOfMonth("2028-02-10")).toBe("2028-02-29");
	});
});

describe("todayIso", () => {
	test("is the local calendar day", () => {
		expect(todayIso(new Date(2026, 11, 6, 23, 59))).toBe("2026-12-06");
		expect(todayIso(new Date(2026, 0, 1, 0, 0))).toBe("2026-01-01");
		expect(isIsoDate(todayIso())).toBe(true);
	});
});

describe("labels from Intl", () => {
	test("formatDate writes an ISO date as the locale does, whatever the time zone", () => {
		const long = { month: "long", year: "numeric" } as const;
		expect(formatDate("2026-12-01", "en-US", long)).toBe("December 2026");
		expect(formatDate("2026-12-01", "de-DE", long)).toBe("Dezember 2026");
		expect(formatDate("2026-01-01", "en-US", { dateStyle: "medium" })).toBe(
			"Jan 1, 2026",
		);
		expect(formatDate("2026-12-31", "de-DE", { dateStyle: "medium" })).toBe(
			"31.12.2026",
		);
		expect(formatDate("2026-12-19", "en-US", { weekday: "long" })).toBe(
			"Saturday",
		);
	});

	test("formatDateSpan folds what the ends share", () => {
		// The space beside the dash is a thin one in newer locale data.
		expect(formatDateSpan("2026-11-01", "2026-11-30", "en-US")).toMatch(
			/^Nov 1\s–\s30, 2026$/,
		);
		// How much German folds depends on the engine's data: "01.–30.11.2026" or both in full.
		expect(formatDateSpan("2026-11-01", "2026-11-30", "de-DE")).toMatch(
			/^01\.(11\.2026)?\s?–\s?30\.11\.2026$/,
		);
	});
});

describe("typed dates", () => {
	test("dateFieldOrder", () => {
		expect(dateFieldOrder("de-DE")).toEqual(["day", "month", "year"]);
		expect(dateFieldOrder("en-GB")).toEqual(["day", "month", "year"]);
		expect(dateFieldOrder("fr-FR")).toEqual(["day", "month", "year"]);
		expect(dateFieldOrder("en-US")).toEqual(["month", "day", "year"]);
		expect(dateFieldOrder("sv-SE")).toEqual(["year", "month", "day"]);
		expect(dateFieldOrder("ja-JP")).toEqual(["year", "month", "day"]);
	});

	test("formatTypedDate is the locale's short numeric date", () => {
		expect(formatTypedDate("2026-12-31", "de-DE")).toBe("31.12.2026");
		expect(formatTypedDate("2026-03-04", "de-DE")).toBe("04.03.2026");
		expect(formatTypedDate("2026-03-04", "en-US")).toBe("03/04/2026");
		expect(formatTypedDate("2026-03-04", "en-GB")).toBe("04/03/2026");
		expect(formatTypedDate("2026-03-04", "fr-FR")).toBe("04/03/2026");
		expect(formatTypedDate("2026-03-04", "de-CH")).toBe("04.03.2026");
		expect(formatTypedDate("2026-03-04", "sv-SE")).toBe("2026-03-04");
	});

	test("parseTypedDate reads the fields in the locale's order", () => {
		expect(parseTypedDate("24.12.2026", "de-DE")).toBe("2026-12-24");
		expect(parseTypedDate("12/24/2026", "en-US")).toBe("2026-12-24");
		expect(parseTypedDate("24/12/2026", "en-GB")).toBe("2026-12-24");
		expect(parseTypedDate("24/12/2026", "fr-FR")).toBe("2026-12-24");
		expect(parseTypedDate("03/04/2026", "en-US")).toBe("2026-03-04");
		expect(parseTypedDate("03/04/2026", "en-GB")).toBe("2026-04-03");
		expect(parseTypedDate("2026-12-24", "sv-SE")).toBe("2026-12-24");
	});

	test("takes any separator, single digits and a two-digit year", () => {
		expect(parseTypedDate("24-12-26", "de-DE")).toBe("2026-12-24");
		expect(parseTypedDate("24/12/2026", "de-DE")).toBe("2026-12-24");
		expect(parseTypedDate("24.12.26", "de-DE")).toBe("2026-12-24");
		expect(parseTypedDate("1 2 2027", "de-DE")).toBe("2027-02-01");
		expect(parseTypedDate("1.2.27", "de-DE")).toBe("2027-02-01");
		expect(parseTypedDate("12.24.26", "en-US")).toBe("2026-12-24");
		expect(parseTypedDate("12-24-2026", "en-US")).toBe("2026-12-24");
		expect(parseTypedDate("  24.12.2026  ", "de-DE")).toBe("2026-12-24");
		expect(parseTypedDate("24.12.2026.", "de-DE")).toBe("2026-12-24");
	});

	test("a year typed first reads as year, month, day in every locale", () => {
		expect(parseTypedDate("2026-12-24", "de-DE")).toBe("2026-12-24");
		expect(parseTypedDate("2026/1/5", "en-US")).toBe("2026-01-05");
		expect(parseTypedDate("2026.12.24", "en-GB")).toBe("2026-12-24");
	});

	test("what it formats, it reads back", () => {
		for (const locale of [
			"de-DE",
			"en-US",
			"en-GB",
			"fr-FR",
			"de-CH",
			"sv-SE",
			"ja-JP",
			"hu-HU",
			"nl-NL",
			"th-TH",
			"ar-EG",
		]) {
			for (const iso of ["2026-12-31", "2026-03-04", "2028-02-29"]) {
				expect(parseTypedDate(formatTypedDate(iso, locale), locale)).toBe(iso);
			}
		}
	});

	test("refuses text that is not a real date", () => {
		for (const text of [
			"",
			"soon",
			"31.02.2026",
			"12.13.2026",
			"24.12",
			"24.12.202",
			"24.12.20266",
			"0.12.2026",
			"24.0.2026",
			"241226",
			"124.12.2026",
			"1.2.3.4",
		]) {
			expect(parseTypedDate(text, "de-DE")).toBeNull();
		}
		expect(parseTypedDate("13/24/2026", "en-US")).toBeNull();
	});

	test("knows leap years", () => {
		expect(parseTypedDate("29.02.2028", "de-DE")).toBe("2028-02-29");
		expect(parseTypedDate("29.02.2026", "de-DE")).toBeNull();
		expect(parseTypedDate("2/29/28", "en-US")).toBe("2028-02-29");
	});
});
