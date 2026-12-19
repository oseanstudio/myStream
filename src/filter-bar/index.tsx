"use client";

import { InputText } from "@unom/ui/form/input-text";
import { cn } from "@unom/ui/lib/utils";
import { Search, X } from "lucide-react";
import {
	type ComponentProps,
	type FC,
	type ReactNode,
	useEffect,
	useRef,
	useState,
} from "react";
import { Button } from "../button";
import { ROW_GAP, Stagger } from "../stagger";

/**
 * A list's controls on one wrapping row: search first, then the filters, then a trailing slot
 * (a view switch, an export). One slot of the page's cadence, with its own rows inside. Beside
 * the search field a button is `size="input"`.
 */
export const FilterBar: FC<{
	/** A `SearchField`. Takes the whole first line on a phone. */
	search?: ReactNode;
	/** The filters: selects, segmented controls. */
	children?: ReactNode;
	/** Pushed to the trailing edge. */
	trailing?: ReactNode;
	className?: string;
}> = ({ search, children, trailing, className }) => (
	<Stagger
		gap={ROW_GAP}
		className={cn("flex flex-wrap items-center gap-2", className)}
	>
		{search && (
			<div className="min-w-0 flex-1 basis-full sm:max-w-xs sm:basis-56">
				{search}
			</div>
		)}
		{children}
		{trailing && (
			<div className="ml-auto flex items-center gap-2">{trailing}</div>
		)}
	</Stagger>
);

/** `value`, `ms` after it last changed. */
export function useDebounced<T>(value: T, ms: number): T {
	const [settled, setSettled] = useState(value);
	useEffect(() => {
		if (ms <= 0) {
			setSettled(value);
			return;
		}
		const timer = setTimeout(() => setSettled(value), ms);
		return () => clearTimeout(timer);
	}, [value, ms]);
	return ms <= 0 ? value : settled;
}

export type SearchFieldLabels = {
	/** Names the field for a screen reader; the placeholder is not a label. */
	label: string;
	/** Names the button that empties it. */
	clear: string;
};

/**
 * A search box: the icon, the text, and a button that empties it. With `debounceMs` it keeps
 * its own draft and hands the text on once typing pauses; emptying it is handed on at once.
 */
export const SearchField: FC<
	{
		value: string;
		onValueChange: (value: string) => void;
		debounceMs?: number;
		labels: SearchFieldLabels;
	} & Omit<
		ComponentProps<typeof InputText>,
		"value" | "defaultValue" | "onChange" | "type" | "aria-label"
	>
> = ({ value, onValueChange, debounceMs = 0, labels, className, ...props }) => {
	const [draft, setDraft] = useState(value);
	// What the caller last heard from, or told, this field.
	const known = useRef(value);
	const settled = useDebounced(draft, debounceMs);
	const emit = useRef(onValueChange);
	emit.current = onValueChange;
	const input = useRef<HTMLInputElement>(null);

	// The caller changed it (a "clear all", a navigation): the draft follows.
	useEffect(() => {
		if (value === known.current) return;
		known.current = value;
		setDraft(value);
	}, [value]);
	// Typing paused: hand the draft on.
	useEffect(() => {
		if (settled === known.current) return;
		known.current = settled;
		emit.current(settled);
	}, [settled]);

	const clear = () => {
		setDraft("");
		if (known.current !== "") {
			known.current = "";
			onValueChange("");
		}
		input.current?.focus();
	};

	return (
		<div className={cn("relative", className)}>
			<Search
				className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
				aria-hidden
			/>
			<InputText
				ref={input}
				type="search"
				autoComplete="off"
				aria-label={labels.label}
				value={draft}
				onChange={(e) => setDraft(e.target.value)}
				// The field has its own clear button; the browser's would be a second one.
				className="pr-11 pl-9 [&::-webkit-search-cancel-button]:appearance-none"
				{...props}
			/>
			{draft !== "" && (
				<Button
					type="button"
					variant="ghost"
					size="icon"
					className="absolute top-1/2 right-1.5 -translate-y-1/2"
					aria-label={labels.clear}
					title={labels.clear}
					onClick={clear}
				>
					<X className="size-4" aria-hidden />
				</Button>
			)}
		</div>
	);
};

/** One active filter as a pill; with `onRemove`, a button takes it off. */
export const FilterChip: FC<{
	label: string;
	onRemove?: () => void;
	/** Needed with `onRemove`: names its button, e.g. `(label) => "Remove filter " + label`. */
	labels?: { remove: (label: string) => string };
	className?: string;
}> = ({ label, onRemove, labels, className }) => (
	<span
		className={cn(
			"inline-flex h-8 max-w-full items-center gap-1 rounded-button border bg-card pl-3 text-sm",
			onRemove ? "pr-1" : "pr-3",
			className,
		)}
	>
		<span className="truncate">{label}</span>
		{onRemove && (
			<button
				type="button"
				aria-label={labels?.remove(label)}
				title={labels?.remove(label)}
				onClick={onRemove}
				// 44 px to the finger inside a 32 px pill.
				className="relative grid size-6 shrink-0 place-items-center rounded-full text-muted-foreground transition-colors before:absolute before:-inset-2.5 hover:bg-primary/15 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
			>
				<X className="size-3.5" aria-hidden />
			</button>
		)}
	</span>
);

/** The filters in force, each removable, and one button that clears them all. Empty: nothing. */
export const ActiveFilters: FC<{
	filters: readonly { id: string; label: string }[];
	onRemove: (id: string) => void;
	onClear: () => void;
	labels: {
		/** Names the group, e.g. "Active filters". */
		label: string;
		remove: (label: string) => string;
		clearAll: string;
	};
	className?: string;
}> = ({ filters, onRemove, onClear, labels, className }) =>
	filters.length === 0 ? null : (
		// biome-ignore lint/a11y/useSemanticElements: a labelled role="group" of chips; no single element fits.
		<div
			role="group"
			aria-label={labels.label}
			className={cn("flex flex-wrap items-center gap-2", className)}
		>
			{filters.map((f) => (
				<FilterChip
					key={f.id}
					label={f.label}
					onRemove={() => onRemove(f.id)}
					labels={labels}
				/>
			))}
			<Button type="button" variant="ghost" size="sm" onClick={onClear}>
				{labels.clearAll}
			</Button>
		</div>
	);
