"use client";

import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import type * as React from "react";
import { useState } from "react";
import { formatDate, toIsoDate } from "@/lib/dates";
import {
	convertPeriod,
	defaultQuarterLabel,
	formatPeriod,
	type ParsedPeriod,
	type PeriodKind,
	parsePeriod,
	stepPeriod,
	toPeriod,
} from "@/lib/periods";
import { cn } from "@/lib/utils";
import { Popover, PopoverContent, PopoverTrigger } from "@/popover";
import type { InputSize } from "./input-text";

export type PeriodPickerLabels = {
	/** Names the button that goes back one period of the current kind. */
	previous: string;
	/** Names the button that goes forward one period of the current kind. */
	next: string;
};

export type PeriodPickerProps = Omit<
	React.ComponentProps<"div">,
	"onChange" | "children"
> & {
	/** The period: `"2026-12"` (month), `"2026-Q4"` (quarter) or `"2026"` (year). */
	value: string;
	onValueChange: (value: string) => void;
	/** The kinds of period on offer; with more than one, the popover has a switch between them. */
	kinds: PeriodKind[];
	/** BCP 47 tag for month and year names. */
	locale: string;
	labels: PeriodPickerLabels;
	/** Names a quarter, e.g. `1. Quartal`. Default `Q1` … `Q4`. */
	quarterLabel?: (quarter: number) => string;
	/** Names the kinds in the switch. Default: `Intl.DisplayNames` for the locale. */
	kindLabels?: Record<PeriodKind, string>;
	size?: InputSize;
	disabled?: boolean;
};

const STEP =
	"flex shrink-0 items-center justify-center rounded-md border border-input text-muted-foreground shadow-sm transition-colors outline-none hover:bg-primary/15 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50";

const CELL =
	"flex h-9 items-center justify-center rounded-md px-2 text-sm whitespace-nowrap transition-colors outline-none hover:bg-primary/15 focus-visible:ring-2 focus-visible:ring-ring aria-pressed:bg-primary aria-pressed:font-medium aria-pressed:text-primary-foreground aria-pressed:hover:bg-primary/90";

const YEAR_PAGE = 12;

function kindName(locale: string, kind: PeriodKind): string {
	try {
		const name = new Intl.DisplayNames(locale, { type: "dateTimeField" }).of(
			kind,
		);
		if (name) return name.charAt(0).toLocaleUpperCase(locale) + name.slice(1);
	} catch {
		// Fall through to the kind itself.
	}
	return kind;
}

/** Moves between the buttons of a grid with the arrow keys, Home and End. */
function gridKeys(columns: number) {
	return (e: React.KeyboardEvent<HTMLElement>) => {
		const buttons = Array.from(
			e.currentTarget.querySelectorAll<HTMLButtonElement>("button"),
		);
		const index = buttons.indexOf(e.target as HTMLButtonElement);
		if (index < 0) return;
		const to =
			e.key === "ArrowLeft"
				? index - 1
				: e.key === "ArrowRight"
					? index + 1
					: e.key === "ArrowUp"
						? index - columns
						: e.key === "ArrowDown"
							? index + columns
							: e.key === "Home"
								? 0
								: e.key === "End"
									? buttons.length - 1
									: -1;
		if (to < 0 || to >= buttons.length) return;
		e.preventDefault();
		buttons[to]?.focus();
	};
}

/**
 * Picks a reporting period. The arrows step by the current kind; the middle button shows the
 * period and opens its months, quarters or years, with a switch between kinds when there are several.
 */
function PeriodPicker({
	value,
	onValueChange,
	kinds,
	locale,
	labels,
	quarterLabel = defaultQuarterLabel,
	kindLabels,
	size = "default",
	disabled,
	className,
	...props
}: PeriodPickerProps) {
	const parsed = parsePeriod(value);
	const [open, setOpen] = useState(false);
	// The year the popover shows; years show a page of them starting here.
	const [shown, setShown] = useState(parsed?.year ?? new Date().getFullYear());
	const height =
		size === "sm" ? "h-9 text-sm" : "h-input-height text-base md:text-sm";
	const stepSize = size === "sm" ? "size-9" : "size-input-height";

	if (!parsed) return null;
	const { kind } = parsed;
	const label = (period: string) =>
		formatPeriod(period, locale, { quarterLabel });
	const year = (y: number) =>
		formatDate(toIsoDate(y, 1, 1), locale, { year: "numeric" });
	const pickPeriod = (next: ParsedPeriod) => {
		onValueChange(toPeriod(next));
		setOpen(false);
	};
	const pageStart =
		shown - ((((shown - parsed.year) % YEAR_PAGE) + YEAR_PAGE) % YEAR_PAGE);
	const yearsStart = kind === "year" ? pageStart : shown;

	return (
		<div
			data-slot="period-picker"
			className={cn("flex items-center gap-1", className)}
			{...props}
		>
			<button
				type="button"
				aria-label={labels.previous}
				title={labels.previous}
				disabled={disabled}
				className={cn(STEP, stepSize)}
				onClick={() => onValueChange(stepPeriod(value, -1))}
			>
				<ChevronLeftIcon className="size-4" aria-hidden="true" />
			</button>
			<Popover
				open={open}
				onOpenChange={(next) => {
					if (next) setShown(parsed.year);
					setOpen(next);
				}}
			>
				<PopoverTrigger asChild>
					<button
						type="button"
						disabled={disabled}
						className={cn(
							"flex min-w-36 flex-1 cursor-pointer items-center justify-center rounded-md border border-input bg-transparent px-3 font-medium whitespace-nowrap tabular-nums shadow-sm transition-colors outline-none hover:bg-primary/15 focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50",
							height,
						)}
					>
						{label(value)}
					</button>
				</PopoverTrigger>
				<PopoverContent align="center" className="flex w-72 flex-col gap-3 p-3">
					{kinds.length > 1 && (
						// biome-ignore lint/a11y/useSemanticElements: a group of toggle buttons; no single element fits.
						<div
							role="group"
							className="grid auto-cols-fr grid-flow-col gap-1 rounded-md bg-muted p-1"
						>
							{kinds.map((k) => (
								<button
									key={k}
									type="button"
									aria-pressed={k === kind}
									className="flex h-8 items-center justify-center rounded-sm px-2 text-sm font-medium text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring aria-pressed:bg-popover aria-pressed:text-foreground aria-pressed:shadow-sm"
									onClick={() => {
										if (k !== kind) onValueChange(convertPeriod(value, k));
									}}
								>
									{kindLabels?.[k] ?? kindName(locale, k)}
								</button>
							))}
						</div>
					)}
					<div className="flex items-center justify-between gap-1">
						<button
							type="button"
							aria-label={
								kind === "year"
									? `${year(yearsStart - YEAR_PAGE)}`
									: year(shown - 1)
							}
							className={cn(STEP, "size-8")}
							onClick={() =>
								setShown(shown - (kind === "year" ? YEAR_PAGE : 1))
							}
						>
							<ChevronLeftIcon className="size-4" aria-hidden="true" />
						</button>
						<span
							aria-live="polite"
							className="text-sm font-medium tabular-nums"
						>
							{kind === "year"
								? `${year(yearsStart)} – ${year(yearsStart + YEAR_PAGE - 1)}`
								: year(shown)}
						</span>
						<button
							type="button"
							aria-label={
								kind === "year"
									? `${year(yearsStart + YEAR_PAGE)}`
									: year(shown + 1)
							}
							className={cn(STEP, "size-8")}
							onClick={() =>
								setShown(shown + (kind === "year" ? YEAR_PAGE : 1))
							}
						>
							<ChevronRightIcon className="size-4" aria-hidden="true" />
						</button>
					</div>
					{kind === "month" && (
						// biome-ignore lint/a11y/useSemanticElements: a group of toggle buttons; no single element fits.
						<div
							role="group"
							className="grid grid-cols-3 gap-1"
							onKeyDown={gridKeys(3)}
						>
							{Array.from({ length: 12 }, (_, i) => {
								const first = toIsoDate(shown, i + 1, 1);
								const selected =
									parsed.kind === "month" &&
									parsed.year === shown &&
									parsed.month === i + 1;
								return (
									<button
										key={first}
										type="button"
										aria-pressed={selected}
										aria-label={formatDate(first, locale, {
											month: "long",
											year: "numeric",
										})}
										className={CELL}
										onClick={() =>
											pickPeriod({ kind: "month", year: shown, month: i + 1 })
										}
									>
										{formatDate(first, locale, { month: "short" })}
									</button>
								);
							})}
						</div>
					)}
					{kind === "quarter" && (
						// biome-ignore lint/a11y/useSemanticElements: a group of toggle buttons; no single element fits.
						<div
							role="group"
							className="grid grid-cols-2 gap-1"
							onKeyDown={gridKeys(2)}
						>
							{[1, 2, 3, 4].map((q) => (
								<button
									key={q}
									type="button"
									aria-pressed={
										parsed.kind === "quarter" &&
										parsed.year === shown &&
										parsed.quarter === q
									}
									className={CELL}
									onClick={() =>
										pickPeriod({ kind: "quarter", year: shown, quarter: q })
									}
								>
									{quarterLabel(q)}
								</button>
							))}
						</div>
					)}
					{kind === "year" && (
						// biome-ignore lint/a11y/useSemanticElements: a group of toggle buttons; no single element fits.
						<div
							role="group"
							className="grid grid-cols-3 gap-1"
							onKeyDown={gridKeys(3)}
						>
							{Array.from({ length: YEAR_PAGE }, (_, i) => yearsStart + i).map(
								(y) => (
									<button
										key={y}
										type="button"
										aria-pressed={parsed.year === y}
										className={CELL}
										onClick={() => pickPeriod({ kind: "year", year: y })}
									>
										{year(y)}
									</button>
								),
							)}
						</div>
					)}
				</PopoverContent>
			</Popover>
			<button
				type="button"
				aria-label={labels.next}
				title={labels.next}
				disabled={disabled}
				className={cn(STEP, stepSize)}
				onClick={() => onValueChange(stepPeriod(value, 1))}
			>
				<ChevronRightIcon className="size-4" aria-hidden="true" />
			</button>
		</div>
	);
}

export {
	convertPeriod,
	formatPeriod,
	type ParsedPeriod,
	type PeriodKind,
	parsePeriod,
	periodOf,
	periodRange,
	stepPeriod,
	toPeriod,
} from "@/lib/periods";
export { PeriodPicker };
