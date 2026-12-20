"use client";

import { CalendarIcon } from "lucide-react";
import type * as React from "react";
import { forwardRef, useState } from "react";
import { Calendar, type CalendarLabels, focusCalendarDay } from "@/calendar";
import {
	formatTypedDate,
	isIsoDate,
	isWithin,
	parseTypedDate,
} from "@/lib/dates";
import { cn } from "@/lib/utils";
import {
	Popover,
	PopoverAnchor,
	PopoverContent,
	PopoverTrigger,
} from "@/popover";
import { type InputSize, InputText } from "./input-text";

type FieldProps = Omit<
	React.ComponentProps<"input">,
	| "value"
	| "defaultValue"
	| "onChange"
	| "type"
	| "size"
	| "min"
	| "max"
	| "name"
>;

export type DateTextInputProps = FieldProps & {
	/** The chosen day as `YYYY-MM-DD`, or null for an empty field. */
	value: string | null;
	/** Receives the day typed, on blur and on Enter, or null once the field is emptied (`clearable`). */
	onValueChange: (value: string | null) => void;
	/** BCP 47 tag: the field shows and reads the locale's short numeric date (`31.12.2026`). */
	locale: string;
	/** Earliest day accepted. */
	min?: string;
	/** Latest day accepted. */
	max?: string;
	/** Field height, as on `InputText`. */
	size?: InputSize;
	/** An emptied field is a value (null). Without it, the last value comes back. */
	clearable?: boolean;
};

/**
 * A field you type a date into, in the locale's order, with `.`, `/` or `-` between the parts and
 * a two-digit year if you like. Read on blur and Enter. Text that is no date, or lies outside
 * `min`…`max`, puts the last value back and marks the field invalid until the next edit.
 */
const DateTextInput = forwardRef<HTMLInputElement, DateTextInputProps>(
	(
		{
			value,
			onValueChange,
			locale,
			min,
			max,
			size,
			clearable = false,
			className,
			onBlur,
			onKeyDown,
			"aria-invalid": ariaInvalid,
			...props
		},
		ref,
	) => {
		// What is being typed; null while the field shows the value.
		const [draft, setDraft] = useState<string | null>(null);
		const [refused, setRefused] = useState(false);
		const current = isIsoDate(value) ? value : null;

		/** Returns false when the entry was refused. */
		const commit = (): boolean => {
			if (draft === null) return true;
			setDraft(null);
			const text = draft.trim();
			if (text === "") {
				setRefused(false);
				if (clearable && current !== null) onValueChange(null);
				return true;
			}
			const parsed = parseTypedDate(text, locale);
			if (!parsed || !isWithin(parsed, min, max)) {
				setRefused(true);
				return false;
			}
			setRefused(false);
			if (parsed !== current) onValueChange(parsed);
			return true;
		};

		return (
			<InputText
				ref={ref}
				data-slot="date-input"
				type="text"
				inputMode="numeric"
				autoComplete="off"
				size={size}
				value={draft ?? (current ? formatTypedDate(current, locale) : "")}
				aria-invalid={refused ? true : ariaInvalid}
				className={cn(
					"tabular-nums aria-invalid:border-destructive aria-invalid:focus-visible:ring-destructive",
					className,
				)}
				onChange={(e) => {
					setDraft(e.target.value);
					if (refused) setRefused(false);
				}}
				onBlur={(e) => {
					commit();
					onBlur?.(e);
				}}
				onKeyDown={(e) => {
					onKeyDown?.(e);
					if (e.key !== "Enter" || e.defaultPrevented) return;
					if (e.nativeEvent.isComposing) return;
					// A form must not go out with an entry that was just refused.
					if (!commit()) e.preventDefault();
				}}
				{...props}
			/>
		);
	},
);
DateTextInput.displayName = "DateTextInput";

export type DatePickerLabels = CalendarLabels & {
	/** Names the calendar button. */
	open: string;
};

export type DatePickerProps = Omit<DateTextInputProps, "className"> & {
	labels: DatePickerLabels;
	/** Goes on the box around the field and its button. */
	className?: string;
	/** Submitted with a form as the ISO date, not as the text the locale writes. */
	name?: string;
};

const BUTTON_SIZES: Record<InputSize, string> = {
	default: "size-8",
	sm: "size-7",
};

/**
 * A date field with a calendar. Type the date in the locale's short form, or open the calendar
 * with the button (or Alt+ArrowDown in the field) and pick one. The value is `YYYY-MM-DD`.
 */
function DatePicker({
	labels,
	className,
	name,
	size = "default",
	locale,
	min,
	max,
	value,
	onValueChange,
	disabled,
	...props
}: DatePickerProps) {
	const [open, setOpen] = useState(false);
	const current = isIsoDate(value) ? value : null;

	return (
		<Popover open={open} onOpenChange={setOpen}>
			<PopoverAnchor asChild>
				<div
					data-slot="date-picker"
					className={cn("relative w-full", className)}
				>
					<DateTextInput
						{...props}
						className={size === "sm" ? "pe-9" : "pe-11"}
						size={size}
						locale={locale}
						min={min}
						max={max}
						value={value}
						onValueChange={onValueChange}
						disabled={disabled}
						onKeyDown={(e) => {
							props.onKeyDown?.(e);
							if (e.key === "ArrowDown" && e.altKey) {
								e.preventDefault();
								setOpen(true);
							}
						}}
					/>
					<PopoverTrigger asChild>
						<button
							type="button"
							aria-label={labels.open}
							title={labels.open}
							disabled={disabled}
							className={cn(
								"absolute end-1.5 top-1/2 flex -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground transition-colors outline-none hover:bg-primary/15 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50",
								BUTTON_SIZES[size],
							)}
						>
							<CalendarIcon className="size-4" aria-hidden="true" />
						</button>
					</PopoverTrigger>
					{name && <input type="hidden" name={name} value={current ?? ""} />}
				</div>
			</PopoverAnchor>
			<PopoverContent
				align="end"
				className="w-auto p-0"
				onOpenAutoFocus={focusCalendarDay}
			>
				<Calendar
					autoFocus
					value={current}
					min={min}
					max={max}
					locale={locale}
					labels={labels}
					onSelect={(date) => {
						if (date !== current) onValueChange(date);
						setOpen(false);
					}}
				/>
			</PopoverContent>
		</Popover>
	);
}

export { DatePicker, DateTextInput };
