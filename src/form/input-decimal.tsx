"use client";

import type * as React from "react";
import { useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
	clampDecimal,
	formatDecimal,
	normalizeDecimal,
	parseDecimal,
} from "@/lib/decimal";
import { cn, mergeRefs } from "@/lib/utils";
import { useSound } from "@/sound/provider";
import type { InputSize } from "./input-text";

export type InputDecimalProps = Omit<
	React.ComponentProps<"input">,
	| "value"
	| "defaultValue"
	| "onChange"
	| "type"
	| "inputMode"
	| "size"
	| "min"
	| "max"
	| "prefix"
> & {
	/** A canonical decimal string (`"1234.5"`, `"-0.25"`), or null for an empty field. Never a float. */
	value: string | null;
	/** Receives the committed value, on blur and on Enter: canonical, rounded to `scale`, clamped. */
	onValueChange: (value: string | null) => void;
	/** BCP 47 tag whose decimal mark and grouping the field reads and writes (`de-DE`). */
	locale: string;
	/** Most fraction digits; more are rounded half away from zero on commit. Default 2. */
	scale?: number;
	/** Fraction digits always shown, padded with zeros (2 shows `19,00`). Default 0. */
	minScale?: number;
	/** Smallest value, as a canonical string; a smaller entry becomes it on blur. */
	min?: string;
	/** Largest value, as a canonical string; a larger entry becomes it on blur. */
	max?: string;
	/** Whether a negative number may be entered. Default false. */
	allowNegative?: boolean;
	/** Shown before the number, inside the field: a currency sign. */
	prefix?: React.ReactNode;
	/** Shown after the number, inside the field: `€`, `%`, a unit. */
	suffix?: React.ReactNode;
	/** Where the number sits. Default `end`, so digits line up down a column. */
	align?: "start" | "end";
	/** Field height, as on `InputText`: `default` or `sm`. */
	size?: InputSize;
};

// InputText's box, drawn by the wrapper so the adornments sit inside the border.
const BOX =
	"flex w-full cursor-text items-center gap-2 rounded-md border border-input bg-transparent px-3 shadow-sm transition-colors focus-within:ring-1 focus-within:ring-ring has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-50 has-[[aria-invalid=true]]:border-destructive has-[[aria-invalid=true]]:ring-destructive";

const BOX_SIZES: Record<InputSize, string> = {
	default: "h-input-height text-base md:text-sm",
	sm: "h-9 text-sm",
};

/**
 * A field for an exact decimal: money, a quantity, a percentage. Type it the locale's way
 * (`1.234,56` in German); the field keeps what is typed until blur or Enter, then reads it,
 * rounds it to `scale` and shows it grouped. Text that is not a number puts the last value back
 * and marks the field invalid until the next edit.
 */
function InputDecimal({
	value,
	onValueChange,
	locale,
	scale = 2,
	minScale = 0,
	min,
	max,
	allowNegative = false,
	prefix,
	suffix,
	align = "end",
	size = "default",
	className,
	style,
	name,
	form,
	disabled,
	ref,
	onFocus,
	onBlur,
	onKeyDown,
	onMouseUp,
	"aria-invalid": ariaInvalid,
	"aria-describedby": describedBy,
	...props
}: InputDecimalProps) {
	const { play } = useSound("focus");
	const input = useRef<HTMLInputElement | null>(null);
	const setRef = useMemo(() => mergeRefs(ref, input), [ref]);
	const prefixId = useId();
	const suffixId = useId();

	// What is being typed; null while the field is not being edited.
	const [draft, setDraft] = useState<string | null>(null);
	const [refused, setRefused] = useState(false);
	// Leaving a field untouched must not rewrite a value that has more digits than `scale`.
	const edited = useRef(false);
	// Set on focus: the text is rewritten for editing, and the new text is then selected.
	const selectNext = useRef(false);
	const justFocused = useRef(false);

	useLayoutEffect(() => {
		if (!selectNext.current || draft === null) return;
		selectNext.current = false;
		input.current?.select();
	}, [draft]);

	const current = value === null ? null : normalizeDecimal(value);
	const editing = (of: string | null) =>
		formatDecimal(of, locale, { minScale, grouping: false });

	/** Reads the draft. Returns the value now in effect, or `"invalid"` when it was refused. */
	const commit = (): string | null | "invalid" => {
		if (draft === null || !edited.current) return current;
		edited.current = false;
		const parsed = parseDecimal(draft, locale, { scale, allowNegative });
		if (parsed === "invalid") {
			setRefused(true);
			return "invalid";
		}
		setRefused(false);
		const next = parsed === null ? null : clampDecimal(parsed, min, max);
		if (next !== current) onValueChange(next);
		return next;
	};

	return (
		// biome-ignore lint/a11y/noStaticElementInteractions: the box only passes a click on its padding or an adornment to the input inside it.
		<div
			data-slot="input-decimal"
			data-size={size}
			className={cn(BOX, BOX_SIZES[size], className)}
			style={style}
			onMouseDown={(e) => {
				if (e.target === input.current || disabled) return;
				e.preventDefault();
				input.current?.focus();
			}}
		>
			{prefix != null && prefix !== false && (
				<span
					id={prefixId}
					data-slot="input-decimal-prefix"
					className="shrink-0 text-muted-foreground select-none"
				>
					{prefix}
				</span>
			)}
			<input
				ref={setRef}
				type="text"
				inputMode="decimal"
				autoComplete="off"
				disabled={disabled}
				form={form}
				value={draft ?? formatDecimal(current, locale, { scale, minScale })}
				aria-invalid={refused ? true : ariaInvalid}
				aria-describedby={
					[
						describedBy,
						prefix != null && prefix !== false && prefixId,
						suffix != null && suffix !== false && suffixId,
					]
						.filter(Boolean)
						.join(" ") || undefined
				}
				className={cn(
					"min-w-0 flex-1 self-stretch bg-transparent tabular-nums outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed",
					align === "end" ? "text-end" : "text-start",
				)}
				onFocus={(e) => {
					play();
					edited.current = false;
					selectNext.current = true;
					justFocused.current = true;
					setDraft(editing(current));
					onFocus?.(e);
				}}
				// The click that focused the field would put the caret back; a number is retyped, not edited.
				onMouseUp={(e) => {
					if (justFocused.current) e.preventDefault();
					justFocused.current = false;
					onMouseUp?.(e);
				}}
				onChange={(e) => {
					edited.current = true;
					setDraft(e.target.value);
					if (refused) setRefused(false);
				}}
				onBlur={(e) => {
					commit();
					setDraft(null);
					onBlur?.(e);
				}}
				onKeyDown={(e) => {
					onKeyDown?.(e);
					if (e.key !== "Enter" || e.defaultPrevented) return;
					if (e.nativeEvent.isComposing) return;
					const next = commit();
					if (next === "invalid") {
						// A form must not go out with an entry that was just refused.
						e.preventDefault();
						setDraft(editing(current));
					} else {
						setDraft(editing(next));
					}
				}}
				{...props}
			/>
			{suffix != null && suffix !== false && (
				<span
					id={suffixId}
					data-slot="input-decimal-suffix"
					className="shrink-0 text-muted-foreground select-none"
				>
					{suffix}
				</span>
			)}
			{/* A form posts the exact value, not the text as the locale writes it. */}
			{name && (
				<input
					type="hidden"
					name={name}
					form={form}
					disabled={disabled}
					value={current ?? ""}
				/>
			)}
		</div>
	);
}

type CurrencyInfo = { scale: number; minScale: number; label: string };

const currencies = new Map<string, CurrencyInfo>();

/** A currency's fraction digits and its sign or code, as `Intl` has them for the locale. */
function currencyInfo(
	locale: string,
	currency: string,
	display: "symbol" | "code",
): CurrencyInfo {
	const key = `${locale}|${currency}|${display}`;
	let info = currencies.get(key);
	if (!info) {
		try {
			const fmt = new Intl.NumberFormat(locale, {
				style: "currency",
				currency,
				currencyDisplay: display,
			});
			const options = fmt.resolvedOptions();
			info = {
				scale: options.maximumFractionDigits ?? 2,
				minScale: options.minimumFractionDigits ?? 2,
				label:
					fmt.formatToParts(0).find((part) => part.type === "currency")
						?.value ?? currency,
			};
		} catch {
			// Not a currency code `Intl` knows the shape of.
			info = { scale: 2, minScale: 2, label: currency };
		}
		currencies.set(key, info);
	}
	return info;
}

export type InputMoneyProps = InputDecimalProps & {
	/** ISO 4217 code. Sets the fraction digits (2 for EUR, 0 for JPY, 3 for KWD) and the suffix. */
	currency: string;
	/** What the suffix shows: the sign (`€`) or the code (`EUR`). Default `symbol`. */
	currencyDisplay?: "symbol" | "code";
};

/** `InputDecimal` for an amount in one currency: its fraction digits, and its sign after the number. */
function InputMoney({
	currency,
	currencyDisplay = "symbol",
	locale,
	scale,
	minScale,
	suffix,
	...props
}: InputMoneyProps) {
	const info = currencyInfo(locale, currency, currencyDisplay);
	return (
		<InputDecimal
			locale={locale}
			scale={scale ?? info.scale}
			minScale={minScale ?? info.minScale}
			suffix={suffix === undefined ? info.label : suffix}
			{...props}
		/>
	);
}

/** `InputDecimal` for a percentage. The value is the number typed: `"19"` is 19 %. */
function InputPercent({
	scale = 2,
	suffix = "%",
	...props
}: InputDecimalProps) {
	return <InputDecimal scale={scale} suffix={suffix} {...props} />;
}

export {
	clampDecimal,
	compareDecimal,
	type DecimalSeparators,
	decimalSeparators,
	type FormatDecimalOptions,
	formatDecimal,
	normalizeDecimal,
	type ParseDecimalOptions,
	parseDecimal,
} from "@/lib/decimal";
export { InputDecimal, InputMoney, InputPercent };
