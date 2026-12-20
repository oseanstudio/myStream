// Exact decimals as strings, for money, quantities and percentages. A value is a canonical
// decimal string ("1234.5", "-0.25"): ASCII digits, a dot, no grouping, no trailing zeros. Nothing
// here goes through `Number`, so no cent is ever lost to a binary float; the digits are handled
// as text and, where they must carry, as `BigInt`.

/** The marks a locale writes numbers with (in Latin digits). */
export type DecimalSeparators = {
	/** Between the whole and the fraction: `,` in `de-DE`, `.` in `en-US`. */
	decimal: string;
	/** Between groups of digits: `.` in `de-DE`, a narrow no-break space in `fr-FR`, `’` in `de-CH`. */
	group: string;
};

export type ParseDecimalOptions = {
	/** Most fraction digits kept; more are rounded half away from zero. Unset keeps them all. */
	scale?: number;
	/** Whether a negative number is a value (default) or `"invalid"`. */
	allowNegative?: boolean;
};

export type FormatDecimalOptions = {
	/** Most fraction digits shown; more are rounded half away from zero. Unset shows them all. */
	scale?: number;
	/** Fraction digits always shown, padded with zeros. Default 0. */
	minScale?: number;
	/** Whether the whole part is grouped the locale's way. Default true. */
	grouping?: boolean;
};

type Digits = { negative: boolean; int: string; frac: string };

const PLAIN = /^([+-])?(\d*)(?:\.(\d*))?$/;

const separators = new Map<string, DecimalSeparators & { minus: string }>();

function marks(locale: string): DecimalSeparators & { minus: string } {
	let found = separators.get(locale);
	if (!found) {
		const parts = new Intl.NumberFormat(locale, {
			numberingSystem: "latn",
		}).formatToParts(-1234567.5);
		const part = (type: Intl.NumberFormatPartTypes) =>
			parts.find((p) => p.type === type)?.value;
		found = {
			decimal: part("decimal") ?? ".",
			group: part("group") ?? "",
			minus: part("minusSign") ?? "-",
		};
		separators.set(locale, found);
	}
	return found;
}

/** The decimal mark and the grouping mark `locale` writes numbers with. */
export function decimalSeparators(locale: string): DecimalSeparators {
	const { decimal, group } = marks(locale);
	return { decimal, group };
}

const count = (text: string, mark: string) => text.split(mark).length - 1;

/** `1.234.567` and `12,34,567`: a short first group, then twos or threes, ending in a three. */
function isGrouped(text: string, mark: string): boolean {
	const groups = text.split(mark);
	const first = groups[0] ?? "";
	const last = groups[groups.length - 1] ?? "";
	if (first.length < 1 || first.length > 3 || last.length !== 3) return false;
	return groups.slice(1, -1).every((g) => g.length === 2 || g.length === 3);
}

/** Splits typed digits and marks into the whole and the fraction, or null when it is no number. */
function split(
	body: string,
	locale: string,
): { int: string; frac: string } | null {
	const dots = count(body, ".");
	const commas = count(body, ",");
	if (dots === 0 && commas === 0) return { int: body, frac: "" };

	if (dots > 0 && commas > 0) {
		// Both marks: the one written last is the decimal mark, in any locale.
		const decimal = body.lastIndexOf(".") > body.lastIndexOf(",") ? "." : ",";
		const group = decimal === "." ? "," : ".";
		if (count(body, decimal) > 1) return null;
		const [int = "", frac = ""] = body.split(decimal);
		if (!isGrouped(int, group)) return null;
		return { int: int.split(group).join(""), frac };
	}

	const mark = dots > 0 ? "." : ",";
	if (dots + commas > 1) {
		// A mark written twice cannot be the decimal mark, so it groups.
		if (!isGrouped(body, mark)) return null;
		return { int: body.split(mark).join(""), frac: "" };
	}

	const [before = "", after = ""] = body.split(mark);
	const { decimal, group } = marks(locale);
	// The locale's own grouping mark, once: `1.234` is 1234 in German. It is only the decimal
	// mark where it cannot be grouping (`1.5`, `0.234`, `1234.5`).
	const groups =
		mark !== decimal &&
		mark === group &&
		after.length === 3 &&
		before.length >= 1 &&
		before.length <= 3 &&
		/[1-9]/.test(before);
	return groups
		? { int: before + after, frac: "" }
		: { int: before, frac: after };
}

/** Rounds the magnitude half up, which with the sign kept apart is half away from zero. */
function round(digits: Digits, scale: number): Digits {
	const { negative, int, frac } = digits;
	const places = Math.max(0, Math.floor(scale));
	if (frac.length <= places) return digits;
	const kept = `${int || "0"}${frac.slice(0, places)}`;
	const up = frac.charCodeAt(places) >= 53; // "5"
	const next = up
		? (BigInt(kept) + 1n).toString().padStart(kept.length, "0")
		: kept;
	const cut = next.length - places;
	return { negative, int: next.slice(0, cut), frac: next.slice(cut) };
}

function canonical({ negative, int, frac }: Digits): string {
	const whole = int.replace(/^0+(?=\d)/, "") || "0";
	const rest = frac.replace(/0+$/, "");
	const zero = whole === "0" && rest === "";
	return `${negative && !zero ? "-" : ""}${whole}${rest ? `.${rest}` : ""}`;
}

function digitsOf(value: string): Digits | null {
	const m = PLAIN.exec(value.trim());
	if (!m || (!m[2] && !m[3])) return null;
	return { negative: m[1] === "-", int: m[2] || "0", frac: m[3] ?? "" };
}

/**
 * The canonical form of a plain decimal string (`"001.50"` → `"1.5"`), rounded to `scale` when
 * given, or null when the text is not one.
 */
export function normalizeDecimal(value: string, scale?: number): string | null {
	const digits = digitsOf(value);
	if (!digits) return null;
	return canonical(scale === undefined ? digits : round(digits, scale));
}

// Spaces of every width, bidi marks, and the apostrophes Swiss grouping is typed with.
const IGNORED = /[\s\u200e\u200f\u061c'\u2019]/g;
const ADORNMENT = /^[\p{Sc}%]+|[\p{Sc}%]+$/gu;
const MINUS = /^[-\u2212\u2013]/;

/**
 * Reads a typed number into a canonical decimal string, null for nothing typed, or `"invalid"`.
 *
 * Takes the locale's decimal mark and grouping (`1.234,56` in `de-DE`, `1,234.56` in `en-US`),
 * and the other mark where it can only mean one thing (`1.5` in German is 1.5, `1.234` is 1234).
 * Spaces, no-break spaces, apostrophes and a currency or percent sign at either end are ignored.
 */
export function parseDecimal(
	text: string,
	locale: string,
	options: ParseDecimalOptions = {},
): string | null | "invalid" {
	const { scale, allowNegative = true } = options;
	const { group } = marks(locale);
	let body = text.replace(IGNORED, "");
	if (group && group !== "." && group !== ",")
		body = body.split(group).join("");
	body = body.replace(ADORNMENT, "");
	if (body === "") return null;

	let negative = false;
	if (MINUS.test(body)) {
		negative = true;
		body = body.slice(1);
	} else if (body.startsWith("+")) {
		body = body.slice(1);
	} else if (body.endsWith("-") || body.endsWith("\u2212")) {
		// The trailing minus of German ledgers: `1.234,56-`.
		negative = true;
		body = body.slice(0, -1);
	}
	// A sign may stand outside the currency sign: `-€5`.
	body = body.replace(ADORNMENT, "");
	if (!/^[\d.,]+$/.test(body) || !/\d/.test(body)) return "invalid";

	const parts = split(body, locale);
	if (!parts) return "invalid";
	const digits: Digits = { negative, int: parts.int || "0", frac: parts.frac };
	const value = canonical(scale === undefined ? digits : round(digits, scale));
	if (value.startsWith("-") && !allowNegative) return "invalid";
	return value;
}

const integers = new Map<string, Intl.NumberFormat>();

/** Groups the whole part the locale's way. `BigInt` keeps every digit of a long number. */
function formatWhole(int: string, locale: string, grouping: boolean): string {
	if (!grouping) return int;
	let fmt = integers.get(locale);
	if (!fmt) {
		fmt = new Intl.NumberFormat(locale, {
			numberingSystem: "latn",
			maximumFractionDigits: 0,
		});
		integers.set(locale, fmt);
	}
	return fmt.format(BigInt(int));
}

/**
 * A decimal string written for `locale`: `"1234.5"` is `1.234,50` in `de-DE` at `minScale` 2.
 * Null, and anything that is not a plain decimal string, gives the empty string.
 */
export function formatDecimal(
	value: string | null | undefined,
	locale: string,
	options: FormatDecimalOptions = {},
): string {
	if (value == null) return "";
	const read = digitsOf(value);
	if (!read) return "";
	const { scale, minScale = 0, grouping = true } = options;
	const rounded = scale === undefined ? read : round(read, scale);
	const pad = Math.max(
		0,
		scale === undefined ? minScale : Math.min(minScale, scale),
	);
	const whole = rounded.int.replace(/^0+(?=\d)/, "") || "0";
	const frac = rounded.frac.replace(/0+$/, "").padEnd(pad, "0");
	const zero = whole === "0" && !/[1-9]/.test(frac);
	const { decimal, minus } = marks(locale);
	return `${rounded.negative && !zero ? minus : ""}${formatWhole(whole, locale, grouping)}${frac ? decimal + frac : ""}`;
}

/** -1 when `a` is smaller, 1 when larger, 0 when equal. Both are plain decimal strings. */
export function compareDecimal(a: string, b: string): -1 | 0 | 1 {
	const x = digitsOf(normalizeDecimal(a) ?? "");
	const y = digitsOf(normalizeDecimal(b) ?? "");
	if (!x || !y) throw new RangeError(`not a decimal: ${x ? b : a}`);
	if (x.negative !== y.negative) return x.negative ? -1 : 1;
	const width = Math.max(x.frac.length, y.frac.length);
	const xs = x.int + x.frac.padEnd(width, "0");
	const ys = y.int + y.frac.padEnd(width, "0");
	if (xs === ys) return 0;
	const larger = xs.length !== ys.length ? xs.length > ys.length : xs > ys;
	return larger !== x.negative ? 1 : -1;
}

/** The nearest value inside `min`…`max`; an absent bound is open. */
export function clampDecimal(
	value: string,
	min?: string | null,
	max?: string | null,
): string {
	if (min != null && compareDecimal(value, min) < 0) {
		return normalizeDecimal(min) ?? value;
	}
	if (max != null && compareDecimal(value, max) > 0) {
		return normalizeDecimal(max) ?? value;
	}
	return value;
}

/** How `locale` writes an amount in one currency. */
export type CurrencyFormat = {
	/** Most fraction digits: 2 for EUR, 0 for JPY, 3 for KWD. */
	scale: number;
	/** Fraction digits always shown. */
	minScale: number;
	/** The sign (`€`) or the code (`EUR`), as `display` asks. */
	label: string;
	/** Whether the locale puts the label before the figure (`$1.00` in `en-US`) or after it (`1,00 €` in `de-DE`). */
	before: boolean;
};

const currencies = new Map<string, CurrencyFormat>();

/** The fraction digits, sign and sign position `Intl` has for `currency` in `locale`. */
export function currencyFormat(
	locale: string,
	currency: string,
	display: "symbol" | "code" = "symbol",
): CurrencyFormat {
	const key = `${locale}|${currency}|${display}`;
	let found = currencies.get(key);
	if (!found) {
		try {
			const fmt = new Intl.NumberFormat(locale, {
				style: "currency",
				currency,
				currencyDisplay: display,
				numberingSystem: "latn",
			});
			const options = fmt.resolvedOptions();
			const parts = fmt.formatToParts(1);
			const at = (type: Intl.NumberFormatPartTypes) =>
				parts.findIndex((p) => p.type === type);
			found = {
				scale: options.maximumFractionDigits ?? 2,
				minScale: options.minimumFractionDigits ?? 2,
				label: parts[at("currency")]?.value ?? currency,
				before: at("currency") < at("integer"),
			};
		} catch {
			// Not a currency code `Intl` knows the shape of.
			found = { scale: 2, minScale: 2, label: currency, before: false };
		}
		currencies.set(key, found);
	}
	return found;
}
