// Calendar maths on ISO date strings (`YYYY-MM-DD`). A date here is a day on the calendar, never
// an instant: nothing reads a clock or a time zone except `todayIso`, and `Date` only appears
// where `Intl` needs one to write a label (always in UTC).

export type DateParts = { year: number; month: number; day: number };

/** The order a locale writes the three fields of a numeric date in. */
export type DateField = "day" | "month" | "year";

const ISO = /^(\d{4})-(\d{2})-(\d{2})$/;

const pad = (n: number, width = 2) => String(n).padStart(width, "0");

const mod = (n: number, by: number) => ((n % by) + by) % by;

export function isLeapYear(year: number): boolean {
	return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

/** Days in a month, `month` counted from 1. */
export function daysInMonth(year: number, month: number): number {
	if (month === 2) return isLeapYear(year) ? 29 : 28;
	return month === 4 || month === 6 || month === 9 || month === 11 ? 30 : 31;
}

/** The fields of `YYYY-MM-DD`, or null when the text is not a real calendar date. */
export function parseIsoDate(iso: string): DateParts | null {
	const m = ISO.exec(iso);
	if (!m) return null;
	const year = Number(m[1]);
	const month = Number(m[2]);
	const day = Number(m[3]);
	if (year < 1 || month < 1 || month > 12) return null;
	if (day < 1 || day > daysInMonth(year, month)) return null;
	return { year, month, day };
}

export function isIsoDate(value: unknown): value is string {
	return typeof value === "string" && parseIsoDate(value) !== null;
}

/** `YYYY-MM-DD` from its fields, `month` counted from 1. Does not validate. */
export function toIsoDate(year: number, month: number, day: number): string {
	return `${pad(year, 4)}-${pad(month)}-${pad(day)}`;
}

function parts(iso: string): DateParts {
	const p = parseIsoDate(iso);
	if (!p) throw new RangeError(`not an ISO date: ${iso}`);
	return p;
}

// Days since 1970-01-01 in the proleptic Gregorian calendar, and back (Howard Hinnant's
// `days_from_civil`). Integer maths only, so no day is ever lost to a time zone.
function toDayNumber({ year, month, day }: DateParts): number {
	const y = month <= 2 ? year - 1 : year;
	const era = Math.floor(y / 400);
	const yearOfEra = y - era * 400;
	const dayOfYear =
		Math.floor((153 * (month + (month > 2 ? -3 : 9)) + 2) / 5) + day - 1;
	const dayOfEra =
		yearOfEra * 365 +
		Math.floor(yearOfEra / 4) -
		Math.floor(yearOfEra / 100) +
		dayOfYear;
	return era * 146097 + dayOfEra - 719468;
}

function fromDayNumber(dayNumber: number): DateParts {
	const z = dayNumber + 719468;
	const era = Math.floor(z / 146097);
	const dayOfEra = z - era * 146097;
	const yearOfEra = Math.floor(
		(dayOfEra -
			Math.floor(dayOfEra / 1460) +
			Math.floor(dayOfEra / 36524) -
			Math.floor(dayOfEra / 146096)) /
			365,
	);
	const dayOfYear =
		dayOfEra -
		(365 * yearOfEra + Math.floor(yearOfEra / 4) - Math.floor(yearOfEra / 100));
	const mp = Math.floor((5 * dayOfYear + 2) / 153);
	const day = dayOfYear - Math.floor((153 * mp + 2) / 5) + 1;
	const month = mp < 10 ? mp + 3 : mp - 9;
	const year = yearOfEra + era * 400 + (month <= 2 ? 1 : 0);
	return { year, month, day };
}

/** Adds (or, negative, subtracts) whole days. */
export function addDays(iso: string, days: number): string {
	const p = fromDayNumber(toDayNumber(parts(iso)) + days);
	return toIsoDate(p.year, p.month, p.day);
}

/** Adds whole months, keeping the day where the month has it (31 January + 1 = 28 February). */
export function addMonths(iso: string, months: number): string {
	const { year, month, day } = parts(iso);
	const total = year * 12 + (month - 1) + months;
	const y = Math.floor(total / 12);
	const m = mod(total, 12) + 1;
	return toIsoDate(y, m, Math.min(day, daysInMonth(y, m)));
}

/** Adds whole years; 29 February lands on the 28th outside a leap year. */
export function addYears(iso: string, years: number): string {
	return addMonths(iso, years * 12);
}

/** Days from `from` to `to`; negative when `to` is earlier. */
export function daysBetween(from: string, to: string): number {
	return toDayNumber(parts(to)) - toDayNumber(parts(from));
}

/** Day of the week: 0 Sunday … 6 Saturday. */
export function weekday(iso: string): number {
	// 1970-01-01 was a Thursday.
	return mod(toDayNumber(parts(iso)) + 4, 7);
}

/** -1 when `a` is earlier, 1 when later, 0 for the same day. */
export function compareDates(a: string, b: string): -1 | 0 | 1 {
	const d = toDayNumber(parts(a)) - toDayNumber(parts(b));
	return d < 0 ? -1 : d > 0 ? 1 : 0;
}

export const isBefore = (a: string, b: string) => compareDates(a, b) < 0;
export const isAfter = (a: string, b: string) => compareDates(a, b) > 0;
export const isSameDay = (a: string, b: string) => compareDates(a, b) === 0;

export const minDate = (a: string, b: string) => (isAfter(a, b) ? b : a);
export const maxDate = (a: string, b: string) => (isBefore(a, b) ? b : a);

/** True when `iso` is neither before `min` nor after `max`; an absent bound is open. */
export function isWithin(
	iso: string,
	min?: string | null,
	max?: string | null,
): boolean {
	return !(min && isBefore(iso, min)) && !(max && isAfter(iso, max));
}

/** The nearest day inside `min`…`max`; an absent bound is open. */
export function clampDate(
	iso: string,
	min?: string | null,
	max?: string | null,
): string {
	if (min && isBefore(iso, min)) return min;
	if (max && isAfter(iso, max)) return max;
	return iso;
}

export function startOfMonth(iso: string): string {
	const { year, month } = parts(iso);
	return toIsoDate(year, month, 1);
}

export function endOfMonth(iso: string): string {
	const { year, month } = parts(iso);
	return toIsoDate(year, month, daysInMonth(year, month));
}

/** The first day of the week holding `iso`; `weekStart` is 0 Sunday … 6 Saturday. */
export function startOfWeek(iso: string, weekStart: number): string {
	return addDays(iso, -mod(weekday(iso) - weekStart, 7));
}

export function endOfWeek(iso: string, weekStart: number): string {
	return addDays(startOfWeek(iso, weekStart), 6);
}

/** Today on the user's own calendar (the local date, not UTC's). */
export function todayIso(now: Date = new Date()): string {
	return toIsoDate(now.getFullYear(), now.getMonth() + 1, now.getDate());
}

// Regions whose week starts on Sunday, for engines that ship no week data.
const SUNDAY_REGIONS = new Set(["US", "CA", "MX", "BR", "JP", "IL", "PH"]);

type LocaleWithWeekInfo = Intl.Locale & {
	getWeekInfo?: () => { firstDay?: number };
	weekInfo?: { firstDay?: number };
};

/**
 * The day a locale's week starts on: 0 Sunday … 6 Saturday. Reads the engine's week data;
 * without it, Monday, or Sunday for `en-US` and the other regions that start there.
 */
export function weekStartsOn(locale: string): number {
	let region: string | undefined;
	try {
		const loc = new Intl.Locale(locale) as LocaleWithWeekInfo;
		const first = (loc.getWeekInfo?.() ?? loc.weekInfo)?.firstDay;
		// Intl counts 1 Monday … 7 Sunday.
		if (typeof first === "number" && first >= 1 && first <= 7) return first % 7;
		region = loc.region ?? loc.maximize().region;
	} catch {
		region = /[-_]([A-Za-z]{2})\b/.exec(locale)?.[1];
	}
	return region && SUNDAY_REGIONS.has(region.toUpperCase()) ? 0 : 1;
}

const formatters = new Map<string, Intl.DateTimeFormat>();

/** A cached `Intl.DateTimeFormat` on the Gregorian calendar in UTC, where an ISO date is unambiguous. */
function formatter(
	locale: string,
	options: Intl.DateTimeFormatOptions,
): Intl.DateTimeFormat {
	const key = `${locale}|${JSON.stringify(options)}`;
	let fmt = formatters.get(key);
	if (!fmt) {
		fmt = new Intl.DateTimeFormat(locale, {
			calendar: "gregory",
			numberingSystem: "latn",
			...options,
			timeZone: "UTC",
		});
		formatters.set(key, fmt);
	}
	return fmt;
}

function utcDate(iso: string): Date {
	const { year, month, day } = parts(iso);
	const date = new Date(Date.UTC(2000, month - 1, day));
	// `Date.UTC` reads a year below 100 as 19xx.
	date.setUTCFullYear(year);
	return date;
}

/** An ISO date written by `Intl` for `locale`, e.g. `{ month: "long", year: "numeric" }`. */
export function formatDate(
	iso: string,
	locale: string,
	options: Intl.DateTimeFormatOptions,
): string {
	return formatter(locale, options).format(utcDate(iso));
}

/** Two ISO dates as the locale's compact range, such as "Nov 1 – 30, 2026". */
export function formatDateSpan(
	from: string,
	to: string,
	locale: string,
	options: Intl.DateTimeFormatOptions = { dateStyle: "medium" },
): string {
	return formatter(locale, options).formatRange(utcDate(from), utcDate(to));
}

const NUMERIC: Intl.DateTimeFormatOptions = {
	year: "numeric",
	month: "2-digit",
	day: "2-digit",
};

/** The order `locale` writes a numeric date in: day, month, year for `de-DE`. */
export function dateFieldOrder(locale: string): DateField[] {
	const order = formatter(locale, NUMERIC)
		.formatToParts(utcDate("2026-12-31"))
		.map((part) => part.type)
		.filter(
			(type): type is DateField =>
				type === "day" || type === "month" || type === "year",
		);
	return order.length === 3 ? order : ["year", "month", "day"];
}

/** An ISO date in the locale's short numeric form, the one a date field shows: `31.12.2026`. */
export function formatTypedDate(iso: string, locale: string): string {
	return formatDate(iso, locale, NUMERIC);
}

/**
 * Reads a typed date into `YYYY-MM-DD`, or null when it is not a real calendar date. The fields
 * come in the locale's order, split by anything that is not a digit (`.`, `/`, `-`, spaces); a
 * year typed first with four digits reads as year, month, day everywhere; a two-digit year
 * means 20xx.
 */
export function parseTypedDate(text: string, locale: string): string | null {
	const typed = text.trim().split(/\D+/).filter(Boolean);
	if (typed.length !== 3) return null;
	const order: DateField[] =
		typed[0]?.length === 4 ? ["year", "month", "day"] : dateFieldOrder(locale);
	const read: Record<DateField, string> = { day: "", month: "", year: "" };
	order.forEach((field, i) => {
		read[field] = typed[i] ?? "";
	});
	if (read.year.length !== 2 && read.year.length !== 4) return null;
	if (read.month.length > 2 || read.day.length > 2) return null;
	const year = Number(read.year) + (read.year.length === 2 ? 2000 : 0);
	const iso = toIsoDate(year, Number(read.month), Number(read.day));
	return parseIsoDate(iso) ? iso : null;
}
