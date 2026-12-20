"use client";

import { CalendarIcon } from "lucide-react";
import type * as React from "react";
import { useId, useState } from "react";
import { Calendar, type CalendarLabels, focusCalendarDay } from "@/calendar";
import {
	type DateRange,
	formatDateRange,
	isSameRange,
} from "@/lib/date-ranges";
import { isIsoDate, todayIso } from "@/lib/dates";
import { cn } from "@/lib/utils";
import { Popover, PopoverContent, PopoverTrigger } from "@/popover";
import { DateTextInput } from "./date-picker";
import type { InputSize } from "./input-text";

export type DateRangePreset = {
	/** What the preset is called, in the page's language. */
	label: string;
	/** The range it picks. Compute it from today with `thisMonth(today)` and its siblings. */
	range: DateRange;
};

export type DateRangePickerLabels = CalendarLabels & {
	/** Names the trigger button, which also shows the range. */
	open: string;
	/** Names the field for the start of the range. */
	from: string;
	/** Names the field for the end of the range. */
	to: string;
};

export type DateRangePickerProps = Omit<
	React.ComponentProps<"button">,
	"value" | "onChange" | "children"
> & {
	/** The range as ISO dates; a null end is open. */
	value: DateRange;
	onValueChange: (value: DateRange) => void;
	/** BCP 47 tag for the field text, the calendar and the trigger's label. */
	locale: string;
	labels: DateRangePickerLabels;
	/** Earliest day that can be picked. */
	min?: string;
	/** Latest day that can be picked. */
	max?: string;
	size?: InputSize;
	/** Shortcuts beside the calendar. */
	presets?: DateRangePreset[];
	/** What the trigger shows while no range is set. */
	placeholder?: string;
	/** Today, which the calendar marks. Default: the user's own date. */
	today?: string;
};

const TRIGGER =
	"flex w-full min-w-0 cursor-pointer items-center gap-2 rounded-md border border-input bg-transparent px-3 text-start shadow-sm transition-colors outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive";

const TRIGGER_SIZES: Record<InputSize, string> = {
	default: "h-input-height text-base md:text-sm",
	sm: "h-9 text-sm",
};

/**
 * One field for a range of days. The trigger shows the range; its popover has a typed field for
 * each end, a calendar to pick the two ends from (the second click completes the range), and
 * the `presets`. Typed ends apply as they are read; a range cannot end before it starts.
 */
function DateRangePicker({
	value,
	onValueChange,
	locale,
	labels,
	min,
	max,
	size = "default",
	presets,
	placeholder,
	today: todayProp,
	className,
	disabled,
	...props
}: DateRangePickerProps) {
	const [open, setOpen] = useState(false);
	// The first click of a range in the calendar, until the second one arrives.
	const [pending, setPending] = useState<string | null>(null);
	const fromId = useId();
	const toId = useId();
	const today = isIsoDate(todayProp) ? todayProp : todayIso();

	const text = formatDateRange(value, locale);
	const pick = (date: string) => {
		if (pending === null) {
			setPending(date);
			return;
		}
		const [from, to] = date < pending ? [date, pending] : [pending, date];
		setPending(null);
		onValueChange({ from, to });
		setOpen(false);
	};

	return (
		<Popover
			open={open}
			onOpenChange={(next) => {
				setOpen(next);
				if (!next) setPending(null);
			}}
		>
			<PopoverTrigger asChild>
				<button
					type="button"
					data-slot="date-range-picker"
					aria-label={text ? `${labels.open}: ${text}` : labels.open}
					disabled={disabled}
					className={cn(TRIGGER, TRIGGER_SIZES[size], className)}
					{...props}
				>
					<CalendarIcon
						className="size-4 shrink-0 text-muted-foreground"
						aria-hidden="true"
					/>
					<span
						className={cn(
							"min-w-0 flex-1 truncate tabular-nums",
							!text && "text-muted-foreground",
						)}
					>
						{text || placeholder || "\u00a0"}
					</span>
				</button>
			</PopoverTrigger>
			<PopoverContent
				align="start"
				className="flex w-auto flex-col gap-0 p-0 sm:flex-row"
				onOpenAutoFocus={focusCalendarDay}
			>
				{presets && presets.length > 0 && (
					<ul
						data-slot="date-range-presets"
						className="flex shrink-0 flex-row flex-wrap gap-1 border-b p-2 sm:w-40 sm:flex-col sm:flex-nowrap sm:border-e sm:border-b-0"
					>
						{presets.map((preset) => {
							const active = isSameRange(preset.range, value);
							return (
								<li key={preset.label} className="shrink-0">
									<button
										type="button"
										aria-pressed={active}
										className="flex h-8 w-full items-center rounded-md px-2 text-start text-sm whitespace-nowrap transition-colors outline-none hover:bg-primary/15 focus-visible:ring-2 focus-visible:ring-ring aria-pressed:bg-primary/15 aria-pressed:font-medium"
										onClick={() => {
											onValueChange(preset.range);
											setOpen(false);
										}}
									>
										{preset.label}
									</button>
								</li>
							);
						})}
					</ul>
				)}
				<div className="flex flex-col">
					{/* w-0 min-w-full: the two fields take the calendar's width and do not widen the panel. */}
					<div className="grid w-0 min-w-full grid-cols-2 gap-2 px-3 pt-3">
						<div className="flex min-w-0 flex-col gap-1">
							<label
								htmlFor={fromId}
								className="text-xs font-medium text-muted-foreground"
							>
								{labels.from}
							</label>
							<DateTextInput
								id={fromId}
								size="sm"
								locale={locale}
								min={min}
								max={value.to ?? max}
								clearable
								value={value.from}
								onValueChange={(from) => onValueChange({ ...value, from })}
							/>
						</div>
						<div className="flex min-w-0 flex-col gap-1">
							<label
								htmlFor={toId}
								className="text-xs font-medium text-muted-foreground"
							>
								{labels.to}
							</label>
							<DateTextInput
								id={toId}
								size="sm"
								locale={locale}
								min={value.from ?? min}
								max={max}
								clearable
								value={value.to}
								onValueChange={(to) => onValueChange({ ...value, to })}
							/>
						</div>
					</div>
					<Calendar
						autoFocus
						className="self-center"
						value={pending ?? value.from}
						rangeStart={pending ?? value.from}
						rangeEnd={pending ? null : value.to}
						defaultMonth={value.from ?? value.to ?? undefined}
						today={today}
						min={min}
						max={max}
						locale={locale}
						labels={labels}
						onSelect={pick}
					/>
				</div>
			</PopoverContent>
		</Popover>
	);
}

export {
	type ClosedDateRange,
	type DateRange,
	formatDateRange,
	isSameRange,
	isValidRange,
	lastMonth,
	lastQuarter,
	lastYear,
	thisMonth,
	thisQuarter,
	thisYear,
} from "@/lib/date-ranges";
export { DateRangePicker };
