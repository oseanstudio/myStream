// Reporting periods as strings: a month `2026-12`, a quarter `2026-Q4`, a year `2026`.

import type { ClosedDateRange } from "./date-ranges";
import { daysInMonth, formatDate, parseIsoDate, toIsoDate } from "./dates";

export type PeriodKind = "month" | "quarter" | "year";

export type ParsedPeriod =
	| { kind: "month"; year: number; month: number }
	| { kind: "quarter"; year: number; quarter: number }
	| { kind: "year"; year: number };

const MONTH = /^(\d{4})-(\d{2})$/;
const QUARTER = /^(\d{4})-Q([1-4])$/;
const YEAR = /^(\d{4})$/;

/** The fields of a period string, or null when it is none of the three shapes. */
export function parsePeriod(period: string): ParsedPeriod | null {
	const year = YEAR.exec(period);
	if (year)
		return Number(year[1]) >= 1
			? { kind: "year", year: Number(year[1]) }
			: null;
	const quarter = QUARTER.exec(period);
	if (quarter) {
		if (Number(quarter[1]) < 1) return null;
		return {
			kind: "quarter",
			year: Number(quarter[1]),
			quarter: Number(quarter[2]),
		};
	}
	const month = MONTH.exec(period);
	if (month) {
		const m = Number(month[2]);
		if (Number(month[1]) < 1 || m < 1 || m > 12) return null;
		return { kind: "month", year: Number(month[1]), month: m };
	}
	return null;
}

function parsed(period: string): ParsedPeriod {
	const p = parsePeriod(period);
	if (!p) throw new RangeError(`not a period: ${period}`);
	return p;
}

/** The period string for its fields. */
export function toPeriod(p: ParsedPeriod): string {
	const year = String(p.year).padStart(4, "0");
	if (p.kind === "year") return year;
	if (p.kind === "quarter") return `${year}-Q${p.quarter}`;
	return `${year}-${String(p.month).padStart(2, "0")}`;
}

/** What a quarter is called when the caller names none: `Q1` … `Q4`. */
export const defaultQuarterLabel = (quarter: number) => `Q${quarter}`;

/**
 * A period as a person reads it: "December 2026", "Q4 2026", "2026". Month and year names come
 * from `Intl`; `quarterLabel` renames the quarter ("4. Quartal").
 */
export function formatPeriod(
	period: string,
	locale: string,
	options: {
		quarterLabel?: (quarter: number) => string;
		month?: "long" | "short";
	} = {},
): string {
	const p = parsed(period);
	const first = toIsoDate(p.year, p.kind === "month" ? p.month : 1, 1);
	if (p.kind === "month") {
		return formatDate(first, locale, {
			month: options.month ?? "long",
			year: "numeric",
		});
	}
	const year = formatDate(first, locale, { year: "numeric" });
	if (p.kind === "year") return year;
	return `${(options.quarterLabel ?? defaultQuarterLabel)(p.quarter)} ${year}`;
}

/** The first and last day a period covers. */
export function periodRange(period: string): ClosedDateRange {
	const p = parsed(period);
	const [first, last] =
		p.kind === "month"
			? [p.month, p.month]
			: p.kind === "quarter"
				? [p.quarter * 3 - 2, p.quarter * 3]
				: [1, 12];
	return {
		from: toIsoDate(p.year, first, 1),
		to: toIsoDate(p.year, last, daysInMonth(p.year, last)),
	};
}

/** The period `steps` after (or, negative, before) this one, of the same kind. */
export function stepPeriod(period: string, steps: number): string {
	const p = parsed(period);
	if (p.kind === "year")
		return toPeriod({ kind: "year", year: p.year + steps });
	const size = p.kind === "month" ? 12 : 4;
	const index = p.kind === "month" ? p.month - 1 : p.quarter - 1;
	const total = p.year * size + index + steps;
	const year = Math.floor(total / size);
	const rest = total - year * size + 1;
	return p.kind === "month"
		? toPeriod({ kind: "month", year, month: rest })
		: toPeriod({ kind: "quarter", year, quarter: rest });
}

/** The month, quarter or year an ISO date falls in. */
export function periodOf(date: string, kind: PeriodKind): string {
	const d = parseIsoDate(date);
	if (!d) throw new RangeError(`not an ISO date: ${date}`);
	if (kind === "year") return toPeriod({ kind, year: d.year });
	if (kind === "quarter") {
		return toPeriod({ kind, year: d.year, quarter: Math.ceil(d.month / 3) });
	}
	return toPeriod({ kind, year: d.year, month: d.month });
}

/** The same stretch of time as another kind: the quarter's first month, the month's year. */
export function convertPeriod(period: string, kind: PeriodKind): string {
	return periodOf(periodRange(period).from, kind);
}
