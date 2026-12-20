"use client";

// What `Combobox`, `MultiSelect` and `TagInput` share: the search contract, the highlighted row,
// the keys, and the popup. The input keeps DOM focus the whole time; the popup is a listbox the
// input points at with `aria-activedescendant`.
import { cn } from "@unom/ui/lib/utils";
import { Popover, PopoverAnchor, PopoverContent } from "@unom/ui/popover";
import { Spinner } from "@unom/ui/spinner";
import { Check, Plus, RotateCw } from "lucide-react";
import {
	type FC,
	type KeyboardEvent,
	type ReactNode,
	useEffect,
	useId,
	useMemo,
	useRef,
	useState,
} from "react";
import { useDebounced } from "../filter-bar";

export type Option = {
	value: string;
	/** What a person reads and what the search matches. */
	label: string;
	/** A second line under the label: an e-mail address, a number. Matched by the search too. */
	description?: string;
	icon?: ReactNode;
	disabled?: boolean;
};

/**
 * The answer to a query. `signal` aborts when a newer query replaces this one or the popup
 * closes; an answer that arrives after that is dropped whether or not the request honours it.
 */
export type OptionSearch = (
	query: string,
	signal: AbortSignal,
) => Promise<readonly Option[]>;

export type OptionLabels = {
	/** Names the list of results for a screen reader, e.g. "Customers". */
	listbox: string;
	/** While the first answer is on its way. */
	loading: string;
	/** When nothing matches. */
	empty: string;
	/** When the search failed, e.g. "Couldn't load the customers". */
	error: string;
	/** The row that asks again after `error`. */
	retry: string;
	/** The row that creates what was typed: `(text) => \`Create "${text}"\``. With `onCreate`. */
	create?: (text: string) => string;
};

type Status = "ready" | "loading" | "error";

export type Row =
	| { kind: "option"; key: string; option: Option }
	| { kind: "create"; key: "create"; text: string }
	| { kind: "retry"; key: "retry" };

/** Lower case without accents, so "muller" finds "Müller". */
export const fold = (s: string) =>
	s.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase();

const matches = (o: Option, query: string) => {
	const needle = fold(query.trim());
	return (
		!needle ||
		fold(o.label).includes(needle) ||
		(!!o.description && fold(o.description).includes(needle))
	);
};

export type OptionsConfig = {
	/** What the person typed; empty shows the first options. */
	query: string;
	/** A fixed list, filtered here. */
	options?: readonly Option[];
	/** The search, in place of `options`. Debounced; the latest answer wins. */
	onSearch?: OptionSearch;
	debounceMs?: number;
	/** Offers a row that creates `query` when no option has that label. */
	creatable?: boolean;
	/** An option to highlight first when the popup opens, e.g. the current value. */
	preferred?: string | null;
	/** Highlight the first row at once. Without it, Enter acts on the text until an arrow key. */
	autoHighlight?: boolean;
	/** Drop options from the list, e.g. tags already added. */
	hide?: (option: Option) => boolean;
	/** A row was chosen with Enter or a click. */
	onPick: (row: Row) => void;
	/** The popup closed by any route: Escape, a click away, a pick. */
	onClose?: () => void;
};

/** The state and keys of one options popup. */
export function useOptions({
	query,
	options,
	onSearch,
	debounceMs = 200,
	creatable,
	preferred,
	autoHighlight = true,
	hide,
	onPick,
	onClose,
}: OptionsConfig) {
	const listId = useId();
	const [open, setOpen] = useState(false);
	const [activeKey, setActiveKey] = useState<string | null>(null);

	// The search. `settled` trails `query` by the debounce; the first, empty query is not delayed.
	const settled = useDebounced(query, debounceMs);
	const latest = useRef(onSearch);
	latest.current = onSearch;
	const live = !!onSearch;
	const [found, setFound] = useState<readonly Option[]>([]);
	const [state, setState] = useState<Status>("loading");
	const [attempt, setAttempt] = useState(0);
	// biome-ignore lint/correctness/useExhaustiveDependencies: `attempt` re-runs the search after an error.
	useEffect(() => {
		if (!open || !live) return;
		const ctrl = new AbortController();
		setState("loading");
		(async () => latest.current?.(settled, ctrl.signal) ?? [])().then(
			(next) => {
				if (ctrl.signal.aborted) return;
				setFound(next);
				setState("ready");
			},
			() => {
				if (!ctrl.signal.aborted) setState("error");
			},
		);
		return () => ctrl.abort();
	}, [open, live, settled, attempt]);
	useEffect(() => {
		if (!open) setFound([]);
	}, [open]);

	const filtered = useMemo(
		() => (live ? [] : (options ?? []).filter((o) => matches(o, query))),
		[live, options, query],
	);
	const items = useMemo(
		() => (live ? found : filtered).filter((o) => !hide?.(o)),
		[live, found, filtered, hide],
	);
	const status: Status = live
		? query !== settled
			? "loading"
			: state
		: "ready";

	const text = query.trim();
	const rows = useMemo<Row[]>(() => {
		const out: Row[] = items.map((option) => ({
			kind: "option",
			key: `o:${option.value}`,
			option,
		}));
		if (creatable && text && !items.some((o) => fold(o.label) === fold(text)))
			out.push({ kind: "create", key: "create", text });
		if (status === "error") out.push({ kind: "retry", key: "retry" });
		return out;
	}, [items, creatable, text, status]);

	const nav = rows.filter((r) => r.kind !== "option" || !r.option.disabled);
	const active =
		nav.find((r) => r.key === activeKey) ??
		(autoHighlight
			? (nav.find((r) => r.kind === "option" && r.option.value === preferred) ??
				nav[0])
			: undefined);
	const activeId = active ? `${listId}-${rows.indexOf(active)}` : undefined;

	useEffect(() => {
		if (open && activeId)
			document.getElementById(activeId)?.scrollIntoView({ block: "nearest" });
	}, [open, activeId]);

	const close = () => {
		setOpen(false);
		setActiveKey(null);
		onClose?.();
	};
	const pick = (row: Row) => {
		if (row.kind === "retry") setAttempt((n) => n + 1);
		else onPick(row);
	};
	const move = (to: number) => {
		const next = nav[Math.max(0, Math.min(nav.length - 1, to))];
		if (next) setActiveKey(next.key);
	};

	const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
		// Enter and the arrows belong to the input method while it composes.
		if (e.nativeEvent.isComposing || e.keyCode === 229) return;
		const at = active ? nav.indexOf(active) : -1;
		switch (e.key) {
			case "ArrowDown":
			case "ArrowUp": {
				e.preventDefault();
				const down = e.key === "ArrowDown";
				if (!open) setOpen(true);
				else move(at < 0 ? (down ? 0 : nav.length - 1) : at + (down ? 1 : -1));
				break;
			}
			// The caret keys of a text field, taken for the list while it is open.
			case "Home":
			case "End":
				if (!open || nav.length === 0) break;
				e.preventDefault();
				move(e.key === "Home" ? 0 : nav.length - 1);
				break;
			case "Enter":
				if (!open || !active) break;
				e.preventDefault();
				pick(active);
				break;
			case "Escape":
				if (!open) break;
				// A dialog around the field stays; only the popup closes.
				e.preventDefault();
				e.stopPropagation();
				close();
				break;
		}
	};

	return {
		listId,
		open,
		setOpen,
		close,
		rows,
		items,
		status,
		active,
		activeId,
		setActiveKey,
		pick,
		onKeyDown,
		/** The ARIA a combobox input carries. */
		aria: {
			role: "combobox" as const,
			"aria-autocomplete": "list" as const,
			"aria-expanded": open,
			"aria-controls": open ? listId : undefined,
			"aria-activedescendant": open ? activeId : undefined,
		},
	};
}

export type OptionsField = ReturnType<typeof useOptions>;

const ROW =
	"relative flex min-h-8 cursor-default select-none items-center gap-2 rounded-sm px-2 py-1.5 text-sm aria-disabled:pointer-events-none aria-disabled:opacity-50 data-[active=true]:bg-primary/15 pointer-coarse:min-h-11 [&_svg]:size-4 [&_svg]:shrink-0";
/** One row of the listbox. The input holds focus, so a row takes the pointer and no key. */
const OptionRow: FC<{
	id: string;
	active: boolean;
	selected: boolean;
	disabled?: boolean;
	onHover: () => void;
	onPick: () => void;
	children: ReactNode;
}> = ({ id, active, selected, disabled, onHover, onPick, children }) => (
	// biome-ignore lint/a11y/useKeyWithClickEvents: the input has the keys; pointer down is stopped on the popup, so the click lands without a blur.
	<div
		id={id}
		role="option"
		tabIndex={-1}
		aria-selected={selected}
		aria-disabled={disabled || undefined}
		data-active={active}
		className={ROW}
		onPointerMove={onHover}
		onClick={onPick}
	>
		{children}
	</div>
);

const NOTE = "flex items-center gap-2 px-2 py-3 text-sm text-muted-foreground";

/**
 * The popup under an options field: the rows as a listbox, then the loading, empty or error
 * line, then the footer. `children` is the field's box, which the popup is as wide as.
 */
export const OptionsPopover: FC<{
	field: OptionsField;
	labels: OptionLabels;
	/** Whether an option is chosen: ticked, and `aria-selected`. */
	selected: (value: string) => boolean;
	multiple?: boolean;
	/** Text under the rows: a count, a hint. Focus stays in the field, so nothing here is a control. */
	footer?: ReactNode;
	/** The field and what sits on it; the popup is as wide as this, and a click on it is not a click outside. */
	children: ReactNode;
	className?: string;
}> = ({ field, labels, selected, multiple, footer, children, className }) => {
	const { rows, status, active } = field;
	const anchor = useRef<HTMLDivElement>(null);
	return (
		<Popover
			open={field.open}
			onOpenChange={(open) => (open ? field.setOpen(true) : field.close())}
		>
			<PopoverAnchor asChild>
				<div ref={anchor} className={cn("relative", className)}>
					{children}
				</div>
			</PopoverAnchor>
			<PopoverContent
				// The listbox inside is the popup; the panel is only its frame.
				role="presentation"
				align="start"
				// Focus stays in the input: typing keeps filtering.
				onOpenAutoFocus={(e) => e.preventDefault()}
				onCloseAutoFocus={(e) => e.preventDefault()}
				onInteractOutside={(e) => {
					const target = e.target;
					if (target instanceof Node && anchor.current?.contains(target))
						e.preventDefault();
				}}
				// A press on the popup must not move focus off the input.
				onPointerDown={(e) => e.preventDefault()}
				className="flex w-(--radix-popover-trigger-width) min-w-48 flex-col overflow-hidden p-0"
			>
				{status === "error" && (
					<div role="status" className={cn(NOTE, "pb-1 text-destructive")}>
						{labels.error}
					</div>
				)}
				<div
					id={field.listId}
					role="listbox"
					aria-label={labels.listbox}
					aria-multiselectable={multiple || undefined}
					aria-busy={status === "loading"}
					className="max-h-64 overflow-y-auto p-1 transition-opacity empty:hidden aria-busy:opacity-60"
				>
					{rows.map((row, i) => {
						const at = {
							id: `${field.listId}-${i}`,
							active: row === active,
							onHover: () => field.setActiveKey(row.key),
							onPick: () => field.pick(row),
						};
						if (row.kind === "create")
							return (
								<OptionRow key={row.key} selected={false} {...at}>
									<Plus aria-hidden />
									<span className="min-w-0 flex-1 truncate">
										{labels.create?.(row.text) ?? row.text}
									</span>
								</OptionRow>
							);
						if (row.kind === "retry")
							return (
								<OptionRow key={row.key} selected={false} {...at}>
									<RotateCw aria-hidden />
									<span className="min-w-0 flex-1 truncate">
										{labels.retry}
									</span>
								</OptionRow>
							);
						const o = row.option;
						const chosen = selected(o.value);
						return (
							<OptionRow
								key={row.key}
								selected={chosen}
								disabled={o.disabled}
								{...at}
							>
								{o.icon}
								<span className="min-w-0 flex-1">
									<span className="block truncate">{o.label}</span>
									{o.description && (
										<span className="block truncate text-xs text-muted-foreground">
											{o.description}
										</span>
									)}
								</span>
								{chosen && <Check className="text-primary" aria-hidden />}
							</OptionRow>
						);
					})}
				</div>
				{status === "loading" && rows.length === 0 && (
					<div role="status" className={NOTE}>
						<Spinner className="size-4" aria-hidden label={labels.loading} />
						{labels.loading}
					</div>
				)}
				{status === "ready" && rows.length === 0 && (
					<div role="status" className={NOTE}>
						{labels.empty}
					</div>
				)}
				{footer && (
					<div className="border-t px-3 py-2 text-xs text-muted-foreground">
						{footer}
					</div>
				)}
			</PopoverContent>
		</Popover>
	);
};
