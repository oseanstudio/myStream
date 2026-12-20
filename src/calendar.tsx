"use client";

import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import type * as React from "react";
import { useEffect, useId, useRef, useState } from "react";
import {
	addDays,
	addMonths,
	addYears,
	clampDate,
	endOfMonth,
	endOfWeek,
	formatDate,
	isIsoDate,
	isWithin,
	parseIsoDate,
	startOfMonth,
	startOfWeek,
	todayIso,
	toIsoDate,
	weekStartsOn as weekStartOf,
} from "@/lib/dates";
import { cn } from "@/lib/utils";

export type CalendarLabels = {
	/** Names the button that goes back a month. */
	previousMonth: string;
	/** Names the button that goes forward a month. */
	nextMonth: string;
};

export type CalendarProps = Omit<
	React.ComponentProps<"div">,
	"onSelect" | "children" | "autoFocus"
> & {
	/** The chosen day as `YYYY-MM-DD`, or null. */
	value?: string | null;
	/** Receives the day that was clicked, or picked with Enter or Space. */
	onSelect?: (date: string) => void;
	/** Days before `min` cannot be picked. */
	min?: string;
	/** Days after `max` cannot be picked. */
	max?: string;
	/** BCP 47 tag: month and weekday names and the first day of the week come from it. */
	locale: string;
	/** Draws a range from this day … */
	rangeStart?: string | null;
	/** … to this one. With only `rangeStart` set, the range follows the pointer and the keyboard. */
	rangeEnd?: string | null;
	/** The words the calendar cannot get from `Intl`. */
	labels: CalendarLabels;
	/** Any day of the month to show when nothing is chosen. Default: today. */
	defaultMonth?: string;
	/** Today, marked `aria-current="date"`. Default: the user's own date. */
	today?: string;
	/** First day of the week, 0 Sunday … 6 Saturday. Default: the locale's. */
	weekStartsOn?: number;
	/** Put focus on the active day when the calendar appears (it opened in a popover). */
	autoFocus?: boolean;
};

type View = "days" | "months" | "years";

// The day grid's size, so the month and year lists replace it without the calendar jumping.
const GRID = "h-62 w-63";

const NAV =
	"flex size-8 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors outline-none hover:bg-primary/15 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-40";

const OPTION =
	"flex items-center justify-center rounded-md text-sm tabular-nums transition-colors outline-none hover:bg-primary/15 focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-40 aria-pressed:bg-primary aria-pressed:font-medium aria-pressed:text-primary-foreground aria-pressed:hover:bg-primary/90 aria-pressed:focus-visible:ring-offset-2 aria-pressed:focus-visible:ring-offset-popover";

const valid = (date: string | null | undefined) =>
	isIsoDate(date) ? date : null;

/** Arrow, Home and End keys on a list laid out in `columns`: the index to move to. */
function listStep(
	key: string,
	index: number,
	count: number,
	columns: number,
): number | null {
	const next =
		key === "ArrowLeft"
			? index - 1
			: key === "ArrowRight"
				? index + 1
				: key === "ArrowUp"
					? index - columns
					: key === "ArrowDown"
						? index + columns
						: key === "Home"
							? 0
							: key === "End"
								? count - 1
								: null;
	return next === null || next < 0 || next >= count ? null : next;
}

/**
 * A month of days to pick one from, or to show a range on. Arrow keys move by day and week, Home
 * and End go to the ends of the week, Page Up and Page Down change the month (with Shift, the
 * year), Enter and Space pick. The caption opens the list of months, and from there of years.
 */
function Calendar({
	value,
	onSelect,
	min,
	max,
	locale,
	rangeStart,
	rangeEnd,
	labels,
	defaultMonth,
	today: todayProp,
	weekStartsOn,
	autoFocus = false,
	className,
	...props
}: CalendarProps) {
	const captionId = useId();
	const root = useRef<HTMLDivElement>(null);
	const today = valid(todayProp) ?? todayIso();
	const chosen = valid(value);
	const start = valid(rangeStart);
	const end = valid(rangeEnd);
	const lower = valid(min);
	const upper = valid(max);
	const firstDay = weekStartsOn ?? weekStartOf(locale);

	// The day the keyboard is on: the one tab stop of the grid, and the month in view.
	const [active, setActive] = useState(() =>
		clampDate(chosen ?? start ?? valid(defaultMonth) ?? today, lower, upper),
	);
	const [view, setView] = useState<View>("days");
	const [hovered, setHovered] = useState<string | null>(null);
	const [within, setWithin] = useState(false);
	// Set when a key or a list moved the active day, so the new one takes focus once drawn.
	const refocus = useRef(autoFocus);

	// A value chosen elsewhere (typed into a field) brings its month into view.
	const [seen, setSeen] = useState(chosen);
	if (seen !== chosen) {
		setSeen(chosen);
		if (chosen) setActive(clampDate(chosen, lower, upper));
	}

	// biome-ignore lint/correctness/useExhaustiveDependencies: runs after each move and view change, which is when the tab stop is somewhere new.
	useEffect(() => {
		if (!refocus.current) return;
		refocus.current = false;
		const stop = root.current?.querySelector<HTMLElement>(
			"[data-active][tabindex='0']",
		);
		if (!stop) return;
		// Centre the year in its list without scrolling the page around it.
		const list = stop.closest<HTMLElement>("[data-slot=calendar-years]");
		if (list) {
			list.scrollTop =
				stop.offsetTop - list.clientHeight / 2 + stop.offsetHeight / 2;
		}
		stop.focus({ preventScroll: !!list });
	}, [active, view]);

	const month = startOfMonth(active);
	const monthEnd = endOfMonth(active);
	const { year: activeYear = 1, month: activeMonth = 1 } =
		parseIsoDate(active) ?? {};
	const selectable = (date: string) => isWithin(date, lower, upper);

	const move = (to: string) => {
		refocus.current = true;
		setActive(clampDate(to, lower, upper));
	};

	const pick = (date: string) => {
		if (!selectable(date)) return;
		setActive(date);
		onSelect?.(date);
	};

	// The range to draw: the one given, or the one being chosen (start to pointer or keyboard).
	const previewEnd =
		start && !end ? (hovered ?? (within ? active : null)) : null;
	const other = end ?? previewEnd;
	const from = start && other && other < start ? other : start;
	const to = start && other && other < start ? start : other;
	const inRange = (date: string) =>
		!!from && !!to && date >= from && date <= to;

	const onGridKeyDown = (e: React.KeyboardEvent<HTMLTableElement>) => {
		if (e.altKey || e.ctrlKey || e.metaKey) return;
		if (e.key === "Enter" || e.key === " ") {
			e.preventDefault();
			pick(active);
			return;
		}
		const steps: Record<string, () => string> = {
			ArrowLeft: () => addDays(active, -1),
			ArrowRight: () => addDays(active, 1),
			ArrowUp: () => addDays(active, -7),
			ArrowDown: () => addDays(active, 7),
			Home: () => startOfWeek(active, firstDay),
			End: () => endOfWeek(active, firstDay),
			PageUp: () => (e.shiftKey ? addYears(active, -1) : addMonths(active, -1)),
			PageDown: () => (e.shiftKey ? addYears(active, 1) : addMonths(active, 1)),
		};
		const step = steps[e.key];
		if (!step) return;
		e.preventDefault();
		move(step());
	};

	// Six weeks from the week holding the 1st, so the grid never changes height.
	const gridStart = startOfWeek(month, firstDay);
	const weeks = Array.from({ length: 6 }, (_, w) =>
		Array.from({ length: 7 }, (_, d) => addDays(gridStart, w * 7 + d)),
	);

	const months = Array.from({ length: 12 }, (_, i) =>
		toIsoDate(activeYear, i + 1, 1),
	);
	const { year: thisYear = activeYear } = parseIsoDate(today) ?? {};
	const firstYear = Math.max(
		1,
		lower
			? (parseIsoDate(lower)?.year ?? 1)
			: Math.min(activeYear, thisYear) - 100,
	);
	const lastYear = Math.min(
		9999,
		upper
			? (parseIsoDate(upper)?.year ?? 9999)
			: Math.max(activeYear, thisYear) + 20,
	);
	const years = Array.from(
		{ length: Math.max(1, lastYear - firstYear + 1) },
		(_, i) => firstYear + i,
	);

	/** The active day carried to another month or year, on the last day where it has no such day. */
	const inMonth = (y: number, m: number) =>
		addMonths(active, (y - activeYear) * 12 + (m - activeMonth));

	// The arrows step what the caption names: a month, or in the month list a year.
	const stepBy = view === "days" ? 1 : 12;
	const previous = addMonths(active, -stepBy);
	const next = addMonths(active, stepBy);
	const canGoBack =
		!lower ||
		(view === "days"
			? endOfMonth(previous) >= lower
			: toIsoDate(activeYear - 1, 12, 31) >= lower);
	const canGoForward =
		!upper ||
		(view === "days"
			? startOfMonth(next) <= upper
			: toIsoDate(activeYear + 1, 1, 1) <= upper);
	const yearOf = (date: string) =>
		formatDate(date, locale, { year: "numeric" });

	return (
		<div
			ref={root}
			data-slot="calendar"
			data-view={view}
			className={cn("inline-flex w-fit flex-col gap-2 p-3", className)}
			{...props}
		>
			<div className="flex items-center justify-between gap-1">
				<button
					type="button"
					data-slot="calendar-previous"
					aria-label={view === "days" ? labels.previousMonth : yearOf(previous)}
					title={view === "days" ? labels.previousMonth : yearOf(previous)}
					disabled={!canGoBack}
					className={cn(NAV, view === "years" && "invisible")}
					onClick={() => setActive(clampDate(previous, lower, upper))}
				>
					<ChevronLeftIcon className="size-4" aria-hidden="true" />
				</button>
				<button
					type="button"
					id={captionId}
					data-slot="calendar-caption"
					className="flex h-8 min-w-0 items-center justify-center rounded-md px-2 text-sm font-medium transition-colors outline-none hover:bg-primary/15 focus-visible:ring-2 focus-visible:ring-ring"
					onClick={() => {
						refocus.current = true;
						setView(
							view === "days" ? "months" : view === "months" ? "years" : "days",
						);
					}}
				>
					<span aria-live="polite" aria-atomic="true" className="truncate">
						{view === "days"
							? formatDate(month, locale, { month: "long", year: "numeric" })
							: view === "months"
								? yearOf(month)
								: `${yearOf(toIsoDate(firstYear, 1, 1))} – ${yearOf(toIsoDate(lastYear, 1, 1))}`}
					</span>
				</button>
				<button
					type="button"
					data-slot="calendar-next"
					aria-label={view === "days" ? labels.nextMonth : yearOf(next)}
					title={view === "days" ? labels.nextMonth : yearOf(next)}
					disabled={!canGoForward}
					className={cn(NAV, view === "years" && "invisible")}
					onClick={() => setActive(clampDate(next, lower, upper))}
				>
					<ChevronRightIcon className="size-4" aria-hidden="true" />
				</button>
			</div>

			{view === "days" && (
				<table
					// biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: an APG date grid; the table keeps the week rows and column headers for assistive tech.
					role="grid"
					data-slot="calendar-grid"
					aria-labelledby={captionId}
					className={cn(GRID, "border-collapse")}
					onKeyDown={onGridKeyDown}
					onFocus={() => setWithin(true)}
					onBlur={() => setWithin(false)}
					onPointerLeave={() => setHovered(null)}
				>
					<thead>
						<tr>
							{weeks[0]?.map((date) => (
								<th
									key={date}
									scope="col"
									abbr={formatDate(date, locale, { weekday: "long" })}
									className="h-8 w-9 p-0 text-center text-xs font-medium text-muted-foreground"
								>
									{formatDate(date, locale, { weekday: "short" })}
								</th>
							))}
						</tr>
					</thead>
					<tbody>
						{weeks.map((week) => (
							<tr key={week[0]}>
								{week.map((date, column) => {
									const disabled = !selectable(date);
									const edge =
										date === chosen || date === start || date === end;
									const banded = inRange(date);
									return (
										// biome-ignore lint/a11y/useKeyWithClickEvents: the grid handles every key for its cells.
										<td
											key={date}
											// biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: the grid pattern's focusable cell is the gridcell itself; a button inside it would hide `aria-selected` from a screen reader.
											role="gridcell"
											data-date={date}
											data-active={date === active ? "" : undefined}
											data-outside={
												date < month || date > monthEnd ? "" : undefined
											}
											tabIndex={date === active ? 0 : -1}
											aria-selected={edge || (!!end && banded)}
											aria-current={date === today ? "date" : undefined}
											aria-disabled={disabled || undefined}
											aria-label={formatDate(date, locale, {
												dateStyle: "full",
											})}
											className={cn(
												"group/day relative p-0 outline-none",
												disabled ? "cursor-not-allowed" : "cursor-pointer",
												banded && "bg-primary/15",
												banded &&
													(date === from || column === 0) &&
													"rounded-s-md",
												banded &&
													(date === to || column === 6) &&
													"rounded-e-md",
												"focus-visible:z-10",
											)}
											onClick={() => pick(date)}
											onPointerEnter={() => setHovered(disabled ? null : date)}
										>
											<span
												className={cn(
													"flex size-9 items-center justify-center rounded-md text-sm tabular-nums transition-colors",
													"group-focus-visible/day:outline-2 group-focus-visible/day:outline-ring",
													edge
														? "bg-primary font-medium text-primary-foreground group-focus-visible/day:outline-offset-2"
														: "group-focus-visible/day:-outline-offset-2",
													!edge &&
														(date < month || date > monthEnd) &&
														"text-muted-foreground",
													!edge &&
														date === today &&
														"font-semibold text-primary",
													disabled
														? "opacity-40"
														: edge
															? "group-hover/day:bg-primary/90"
															: "group-hover/day:bg-primary/15",
												)}
											>
												{parseIsoDate(date)?.day}
											</span>
										</td>
									);
								})}
							</tr>
						))}
					</tbody>
				</table>
			)}

			{view === "months" && (
				// biome-ignore lint/a11y/useSemanticElements: a labelled group of toggle buttons; no single element fits.
				<div
					role="group"
					data-slot="calendar-months"
					aria-labelledby={captionId}
					className={cn(GRID, "grid grid-cols-3 gap-1")}
					onKeyDown={(e) => {
						const to = listStep(e.key, activeMonth - 1, 12, 3);
						if (to === null) return;
						e.preventDefault();
						move(inMonth(activeYear, to + 1));
					}}
				>
					{months.map((first, i) => (
						<button
							key={first}
							type="button"
							data-active={i + 1 === activeMonth ? "" : undefined}
							tabIndex={i + 1 === activeMonth ? 0 : -1}
							aria-pressed={i + 1 === activeMonth}
							aria-label={formatDate(first, locale, {
								month: "long",
								year: "numeric",
							})}
							disabled={
								(!!lower && endOfMonth(first) < lower) ||
								(!!upper && first > upper)
							}
							className={OPTION}
							onClick={() => {
								move(inMonth(activeYear, i + 1));
								setView("days");
							}}
						>
							{formatDate(first, locale, { month: "short" })}
						</button>
					))}
				</div>
			)}

			{view === "years" && (
				// biome-ignore lint/a11y/useSemanticElements: a labelled group of toggle buttons; no single element fits.
				<div
					role="group"
					data-slot="calendar-years"
					aria-labelledby={captionId}
					className={cn(
						GRID,
						"relative grid auto-rows-[2.25rem] grid-cols-4 gap-1 overflow-y-auto",
					)}
					onKeyDown={(e) => {
						const to = listStep(e.key, activeYear - firstYear, years.length, 4);
						if (to === null) return;
						e.preventDefault();
						move(inMonth(firstYear + to, activeMonth));
					}}
				>
					{years.map((year) => (
						<button
							key={year}
							type="button"
							data-active={year === activeYear ? "" : undefined}
							tabIndex={year === activeYear ? 0 : -1}
							aria-pressed={year === activeYear}
							className={OPTION}
							onClick={() => {
								move(inMonth(year, activeMonth));
								setView("months");
							}}
						>
							{yearOf(toIsoDate(year, 1, 1))}
						</button>
					))}
				</div>
			)}
		</div>
	);
}

/**
 * For `PopoverContent onOpenAutoFocus` around a `Calendar`: focus goes to the day the keyboard is
 * on, not to the first control. Inside a dialog the popover would otherwise take the month button.
 */
function focusCalendarDay(event: Event) {
	const day = (
		event.currentTarget as HTMLElement | null
	)?.querySelector<HTMLElement>(
		"[data-slot=calendar] [data-active][tabindex='0']",
	);
	if (!day) return;
	event.preventDefault();
	day.focus();
}

export { Calendar, focusCalendarDay };
