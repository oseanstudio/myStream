// The ranges a date filter offers, counted from a given day. Pure: the caller passes today.

import {
	addMonths,
	endOfMonth,
	formatDate,
	formatDateSpan,
	isAfter,
	parseIsoDate,
	startOfMonth,
	toIsoDate,
} from "./dates";

/** A range of ISO dates (`YYYY-MM-DD`), both ends included; a null end is open. */
export type DateRange = { from: string | null; to: string | null };

/** A range with both ends set. */
export type ClosedDateRange = { from: string; to: string };

/** 1 January … 12 December; anything else counts as January. */
function startMonth(fiscalYearStartMonth: number): number {
	const m = Math.floor(fiscalYearStartMonth);
	return m >= 1 && m <= 12 ? m : 1;
}

function months(from: string, count: number): ClosedDateRange {
	return { from, to: endOfMonth(addMonths(from, count - 1)) };
}

/** The first day of the fiscal year holding `today`. */
function fiscalYearStart(today: string, fiscalYearStartMonth: number): string {
	const p = parseIsoDate(today);
	if (!p) throw new RangeError(`not an ISO date: ${today}`);
	const start = startMonth(fiscalYearStartMonth);
	return toIsoDate(p.month >= start ? p.year : p.year - 1, start, 1);
}

/** The calendar month holding `today`. The fiscal year does not move a month. */
export function thisMonth(
	today: string,
	_fiscalYearStartMonth = 1,
): ClosedDateRange {
	return months(startOfMonth(today), 1);
}

export function lastMonth(
	today: string,
	_fiscalYearStartMonth = 1,
): ClosedDateRange {
	return months(addMonths(startOfMonth(today), -1), 1);
}

/**
 * The quarter holding `today`. Quarters count from the fiscal year's first month, so a year
 * starting in January, April, July or October has the calendar quarters.
 */
export function thisQuarter(
	today: string,
	fiscalYearStartMonth = 1,
): ClosedDateRange {
	const yearStart = fiscalYearStart(today, fiscalYearStartMonth);
	const p = parseIsoDate(today);
	const s = parseIsoDate(yearStart);
	if (!p || !s) throw new RangeError(`not an ISO date: ${today}`);
	const elapsed = (p.year - s.year) * 12 + (p.month - s.month);
	return months(addMonths(yearStart, Math.floor(elapsed / 3) * 3), 3);
}

export function lastQuarter(
	today: string,
	fiscalYearStartMonth = 1,
): ClosedDateRange {
	return months(
		addMonths(thisQuarter(today, fiscalYearStartMonth).from, -3),
		3,
	);
}

/** The fiscal year holding `today`: the calendar year unless a start month (1–12) is given. */
export function thisYear(
	today: string,
	fiscalYearStartMonth = 1,
): ClosedDateRange {
	return months(fiscalYearStart(today, fiscalYearStartMonth), 12);
}

export function lastYear(
	today: string,
	fiscalYearStartMonth = 1,
): ClosedDateRange {
	return months(
		addMonths(fiscalYearStart(today, fiscalYearStartMonth), -12),
		12,
	);
}

/** Open ends are fine; a start after the end is the one invalid range. */
export function isValidRange(range: DateRange): boolean {
	return !(range.from && range.to && isAfter(range.from, range.to));
}

export function isSameRange(a: DateRange, b: DateRange): boolean {
	return (
		(a.from ?? null) === (b.from ?? null) && (a.to ?? null) === (b.to ?? null)
	);
}

/**
 * A range as the locale writes it: "Nov 1 – 30, 2026". An open end stays open ("Nov 1, 2026 –"),
 * and no range at all is the empty string.
 */
export function formatDateRange(
	range: DateRange,
	locale: string,
	options: Intl.DateTimeFormatOptions = { dateStyle: "medium" },
): string {
	const { from, to } = range;
	if (from && to) return formatDateSpan(from, to, locale, options);
	if (from) return `${formatDate(from, locale, options)} –`;
	if (to) return `– ${formatDate(to, locale, options)}`;
	return "";
}
