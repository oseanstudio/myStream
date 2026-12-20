"use client";

import { cn } from "@unom/ui/lib/utils";
import { ArrowDown, ArrowUp, ChevronsUpDown, X } from "lucide-react";
import { AnimatePresence, motion, type Variants } from "motion/react";
import {
	type CSSProperties,
	cloneElement,
	type ReactElement,
	type ReactNode,
	useEffect,
	useRef,
	useState,
} from "react";
import { Button } from "../button";
import { ROW, ROW_EXIT, ROW_GAP, staggerProps } from "../stagger";
import { MotionTableBody, MotionTableRow, RowDetails, WIDE } from "../table";
import { Checkbox } from "./checkbox";

/** The width a `wide` column appears at; `true` is `md`. */
export type DataTableBreakpoint = "md" | "lg" | "xl";

export type DataTableColumn<Row> = {
	id: string;
	header: ReactNode;
	cell: (row: Row) => ReactNode;
	align?: "start" | "end";
	/** A number or an amount: end-aligned, `tabular-nums`, never wrapped. */
	numeric?: boolean;
	/** Its header is a button that asks for the next sort through `onSort`; without `onSort`, plain text. */
	sortable?: boolean;
	/**
	 * Only a wide screen has room for it: hidden below `md` (or the named width), where its value
	 * rides the first cell's details line under its header. The first column is never `wide`.
	 */
	wide?: boolean | DataTableBreakpoint;
	/**
	 * What a narrower screen does with the column: `"fold"` (the default) shows its value on the
	 * first cell's details line, `"hide"` drops it. `"hide"` on a column that is not `wide` makes it
	 * `wide`, from `md`.
	 */
	phone?: "fold" | "hide";
	/**
	 * Whether the row has nothing for this column, so a folded line leaves it out instead of
	 * printing "City —". Without it a cell that renders nothing, `null`, an empty string or a
	 * lone dash is empty; any other element is not.
	 */
	isEmpty?: (row: Row) => boolean;
	/**
	 * One line: the cell is cut with an ellipsis, and a text or number cell carries its whole
	 * value as its `title`. A cut column counts for no width of its own, so say how much it may
	 * have with `width` (`"30%"`, `"16rem"`); the other columns keep theirs.
	 */
	truncate?: boolean;
	/** A CSS width for the column, e.g. `"8rem"`. */
	width?: string;
	/** The column's cell in the totals row. */
	footer?: ReactNode;
};

export type DataTableSort = { id: string; dir: "asc" | "desc" };

export type DataTableTone = "default" | "warn" | "error";

export type DataTableLabels<Row> = {
	/** Names the checkbox that selects every row on the page. */
	selectAll: string;
	/** Names a row's checkbox, e.g. "Select invoice RE-2026-0042". */
	selectRow: (row: Row) => string;
	/** The bulk bar's count, e.g. "3 selected". */
	selected: (count: number) => string;
	clearSelection: string;
	/** Names the trailing actions column for a screen reader. */
	actions?: string;
};

type Selection<Row> =
	| {
			selected?: undefined;
			onSelectedChange?: undefined;
			bulk?: undefined;
			labels?: { actions?: string };
	  }
	| {
			/** The selected row keys. May hold keys of rows on other pages. */
			selected: ReadonlySet<string>;
			onSelectedChange: (next: ReadonlySet<string>) => void;
			/**
			 * The actions for the selection (`size="sm"` buttons). While rows are selected a bar shows
			 * the count, these and a clear button: over the header row, or stuck to the bottom of a
			 * phone.
			 */
			bulk?: (keys: ReadonlySet<string>) => ReactNode;
			labels: DataTableLabels<Row>;
	  };

export type DataTableProps<Row> = {
	columns: readonly DataTableColumn<Row>[];
	rows: readonly Row[];
	rowKey: (row: Row) => string;
	/** One muted line, shown instead of the table when there are no rows. */
	empty: ReactNode;
	sort?: DataTableSort | null;
	/** The next sort a header asks for: ascending, then descending, then none. */
	onSort?: (next: DataTableSort | null) => void;
	/**
	 * The caller's link element for a row (`<Link to=… />`). The first cell's content renders
	 * inside it and it stretches over the row, so the row opens on a click, a middle click or
	 * ⌘-click. The checkbox and the actions stay clickable above it; anything else a cell wants
	 * clickable takes `relative z-10`.
	 */
	rowLink?: (row: Row) => ReactElement<Record<string, unknown>> | null;
	/** The trailing cell: at most two buttons, or a `RowMenu`. Disable them while `busy`. */
	actions?: (row: Row, state: { busy: boolean }) => ReactNode;
	/** A quiet accent on the row's leading edge, e.g. `"warn"` for overdue. */
	rowTone?: (row: Row) => DataTableTone;
	/** Rows being acted on: dimmed, their checkbox and link switched off. */
	busyKeys?: ReadonlySet<string>;
	/** The header row sticks to the top of the page while the table scrolls under it. */
	stickyHeader?: boolean;
	/** Where it sticks: the height of whatever is already stuck above, as a CSS length. */
	stickyTop?: string;
	/** The surface the table sits on, which the stuck header and the bulk bar must cover. */
	surface?: "card" | "background";
	/**
	 * Names the list the rows belong to. Rows stagger in when the table mounts; while the key
	 * stays, rows change in place (a sort, a page, a refetch); a new key swaps them with one short
	 * fade.
	 */
	viewKey?: string;
	/** Names the table for a screen reader. */
	label?: string;
	className?: string;
} & Selection<Row>;

const CELL_AT: Record<DataTableBreakpoint, string> = {
	md: WIDE,
	lg: "hidden lg:table-cell",
	xl: "hidden xl:table-cell",
};
const DETAIL_UNTIL: Record<DataTableBreakpoint, string> = {
	md: "md:hidden",
	lg: "lg:hidden",
	xl: "xl:hidden",
};
const TIERS = ["base", "md", "lg", "xl"] as const;
// The table's trailing inset is the card's; whichever column is last at a width carries it.
const END_PAD = {
	base: ["pr-2", "pr-padding-card"],
	md: ["md:pr-3", "md:pr-padding-card"],
	lg: ["lg:pr-3", "lg:pr-padding-card"],
	xl: ["xl:pr-3", "xl:pr-padding-card"],
} as const;
const TONE: Record<DataTableTone, string | undefined> = {
	default: undefined,
	warn: "shadow-[inset_3px_0_0_var(--warning)]",
	error: "shadow-[inset_3px_0_0_var(--destructive)]",
};
const SURFACE = { card: "bg-card", background: "bg-background" } as const;
const SURFACE_FROM_SM = {
	card: "sm:bg-card",
	background: "sm:bg-background",
} as const;
// Labels, not object targets: the bar's buttons inherit a label and play their own entrance
// with it. An object `initial` here leaves them stuck at scale 0 when the bar mounts late.
const BAR: Variants = {
	from: { opacity: 0, y: 6 },
	enter: { opacity: 1, y: 0 },
	exit: ROW_EXIT,
};
// The row's link: its `::after` covers the row, and carries the focus ring.
const LINK =
	"outline-none after:absolute after:inset-0 focus-visible:after:rounded-sm focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-ring";

const breakpointOf = <Row,>(
	c: DataTableColumn<Row>,
): DataTableBreakpoint | null =>
	c.wide === true ? "md" : c.wide || (c.phone === "hide" ? "md" : null);

const NO_VALUE = new Set(["", "-", "–", "—"]);

/** A cell that shows nothing: no content, an empty string or a lone dash. */
const isBlank = (node: ReactNode): boolean =>
	node == null ||
	typeof node === "boolean" ||
	(typeof node === "string" && NO_VALUE.has(node.trim())) ||
	(Array.isArray(node) && node.every(isBlank));

const tierOf = (bp: DataTableBreakpoint | null) =>
	bp === null ? 0 : TIERS.indexOf(bp);

/**
 * A table for a server-driven list: the caller holds the rows, the sort, the page and the
 * selection, and this draws them. On a phone the `wide` columns fold under the first cell, so
 * nothing scrolls sideways. Put it in a `Card` with `CardContent flush`.
 */
export function DataTable<Row>({
	columns: allColumns,
	rows,
	rowKey,
	empty,
	sort = null,
	onSort,
	selected,
	onSelectedChange,
	bulk,
	labels,
	rowLink,
	actions,
	rowTone,
	busyKeys,
	stickyHeader = false,
	stickyTop = "0px",
	surface = "card",
	viewKey = "",
	label,
	className,
}: DataTableProps<Row>) {
	// The first table this instance draws staggers in; a later view only fades.
	const mounted = useRef(false);
	useEffect(() => {
		mounted.current = true;
	}, []);
	// The row a Shift-click extends from.
	const anchor = useRef<string | null>(null);
	const shift = useRef(false);

	const [first, ...rest] = allColumns;
	if (!first) return null;
	if (rows.length === 0) {
		return (
			<p
				className={cn(
					"p-padding-card text-sm text-muted-foreground",
					className,
				)}
			>
				{empty}
			</p>
		);
	}

	const columns = [
		{ column: first, at: null },
		...rest.map((column) => ({ column, at: breakpointOf(column) })),
	];
	const folded = columns.filter(
		(c) => c.at !== null && c.column.phone !== "hide",
	);
	const foldedUntil = TIERS[
		Math.max(1, ...folded.map((c) => tierOf(c.at)))
	] as DataTableBreakpoint;
	const lastAt = TIERS.map((_, tier) =>
		columns.reduce((last, c, i) => (tierOf(c.at) <= tier ? i : last), 0),
	);
	const endPad = (index: number) =>
		actions
			? "pr-2 md:pr-3"
			: TIERS.map((t, tier) => END_PAD[t][lastAt[tier] === index ? 1 : 0]);

	const keys = rows.map(rowKey);
	const selection =
		selected && onSelectedChange
			? {
					selected,
					onChange: onSelectedChange,
					labels: labels as DataTableLabels<Row>,
				}
			: null;
	const isBusy = (key: string) => busyKeys?.has(key) === true;
	const selectable = keys.filter((k) => !isBusy(k));
	const picked = selection
		? selectable.filter((k) => selection.selected.has(k)).length
		: 0;

	const toggleAll = (checked: boolean) => {
		if (!selection) return;
		const next = new Set(selection.selected);
		for (const k of selectable) {
			if (checked) next.add(k);
			else next.delete(k);
		}
		anchor.current = null;
		selection.onChange(next);
	};
	const toggle = (key: string, checked: boolean) => {
		if (!selection) return;
		const next = new Set(selection.selected);
		const from =
			shift.current && anchor.current !== null
				? keys.indexOf(anchor.current)
				: -1;
		const to = keys.indexOf(key);
		const range =
			from >= 0
				? keys.slice(Math.min(from, to), Math.max(from, to) + 1)
				: [key];
		for (const k of range) {
			if (isBusy(k)) continue;
			if (checked) next.add(k);
			else next.delete(k);
		}
		anchor.current = key;
		shift.current = false;
		selection.onChange(next);
	};

	const sticky = stickyHeader
		? cn(
				"sticky top-(--data-table-top) z-20 shadow-[inset_0_-1px_0_var(--border)] first:rounded-tl-(--mat-radius) last:rounded-tr-(--mat-radius)",
				SURFACE[surface],
			)
		: undefined;
	const hasFooter = columns.some((c) => c.column.footer !== undefined);
	const count = selection?.selected.size ?? 0;

	return (
		<div
			className={cn("relative flex flex-col", className)}
			style={{ "--data-table-top": stickyTop } as CSSProperties}
		>
			{selection && (
				// Always mounted, so the first selection is announced too.
				<span className="sr-only" aria-live="polite">
					{count > 0 ? selection.labels.selected(count) : ""}
				</span>
			)}
			<AnimatePresence>
				{selection && bulk && count > 0 && (
					<div
						key="bulk"
						className={cn(
							"z-30 max-sm:sticky max-sm:bottom-[calc(var(--app-bottom-inset,0px)+0.75rem)] max-sm:order-last max-sm:px-3 max-sm:pb-3 sm:h-0",
							stickyHeader
								? "sm:sticky sm:top-(--data-table-top)"
								: "sm:relative",
						)}
					>
						<motion.div
							variants={BAR}
							initial="from"
							animate="enter"
							exit="exit"
							className={cn(
								"flex flex-wrap items-center gap-x-3 gap-y-1 max-sm:rounded-card max-sm:border max-sm:bg-neutral-accent max-sm:py-2 max-sm:pr-2 max-sm:pl-4",
								"sm:absolute sm:top-0 sm:right-0 sm:left-[calc(var(--spacing-padding-card)+1.75rem)] sm:min-h-10 sm:pr-[calc(var(--spacing-padding-card)-0.625rem)]",
								SURFACE_FROM_SM[surface],
							)}
						>
							<p className="text-sm font-medium tabular-nums">
								{selection.labels.selected(count)}
							</p>
							<div className="flex flex-wrap items-center gap-1">
								{bulk(selection.selected)}
							</div>
							<Button
								type="button"
								variant="ghost"
								size="icon"
								className="ml-auto"
								aria-label={selection.labels.clearSelection}
								title={selection.labels.clearSelection}
								onClick={() => {
									anchor.current = null;
									selection.onChange(new Set());
								}}
							>
								<X className="size-4" aria-hidden />
							</Button>
						</motion.div>
					</div>
				)}
			</AnimatePresence>
			<table className="w-full caption-bottom text-sm" aria-label={label}>
				<thead>
					<tr className={stickyHeader ? undefined : "border-b"}>
						{selection && (
							<th
								className={cn(
									"h-10 w-px pr-0 pl-padding-card text-start align-middle",
									sticky,
								)}
							>
								<Checkbox
									className="z-10"
									aria-label={selection.labels.selectAll}
									disabled={selectable.length === 0}
									checked={
										picked === 0
											? false
											: picked === selectable.length
												? true
												: "indeterminate"
									}
									onCheckedChange={(v) => toggleAll(v === true)}
								/>
							</th>
						)}
						{columns.map(({ column, at }, i) => {
							const end = column.numeric || column.align === "end";
							const dir = sort?.id === column.id ? sort.dir : null;
							// Without `onSort` a header is a name: a button that does nothing would lie.
							const sortable = column.sortable && onSort !== undefined;
							return (
								<th
									key={column.id}
									scope="col"
									aria-sort={
										sortable
											? dir === "asc"
												? "ascending"
												: dir === "desc"
													? "descending"
													: "none"
											: undefined
									}
									style={column.width ? { width: column.width } : undefined}
									className={cn(
										"h-10 whitespace-nowrap px-2 align-middle md:px-3 font-medium text-muted-foreground",
										end ? "text-end" : "text-start",
										i === 0 &&
											!selection &&
											"pl-padding-card md:pl-padding-card",
										endPad(i),
										at && CELL_AT[at],
										sticky,
									)}
								>
									{sortable ? (
										<SortButton
											dir={dir}
											end={end}
											onClick={() =>
												onSort(
													dir === null
														? { id: column.id, dir: "asc" }
														: dir === "asc"
															? { id: column.id, dir: "desc" }
															: null,
												)
											}
										>
											{column.header}
										</SortButton>
									) : (
										column.header
									)}
								</th>
							);
						})}
						{actions && (
							<th className={cn("h-10 w-px", sticky)}>
								{labels?.actions && (
									<span className="sr-only">{labels.actions}</span>
								)}
							</th>
						)}
					</tr>
				</thead>
				<Body
					key={viewKey}
					entrance={mounted.current ? "fade" : "stagger"}
					keys={keys}
				>
					{(late) =>
						rows.map((row, r) => {
							const key = keys[r] as string;
							const busy = isBusy(key);
							const isSelected = selection?.selected.has(key) === true;
							const tone = TONE[rowTone?.(row) ?? "default"];
							const link = rowLink?.(row) ?? null;
							return (
								<MotionTableRow
									key={key}
									variants={ROW}
									{...(late(key) ? { initial: false, animate: "enter" } : {})}
									data-state={isSelected ? "selected" : undefined}
									aria-busy={busy || undefined}
									className={cn(
										"relative",
										busy && "pointer-events-none [&>td]:opacity-60",
									)}
								>
									{selection && (
										<td
											className={cn(
												"h-11 w-px pr-0 pl-padding-card align-middle",
												tone,
											)}
										>
											<Checkbox
												className="z-10"
												aria-label={selection.labels.selectRow(row)}
												checked={isSelected}
												disabled={busy}
												// A Shift-click would otherwise select the text between the two rows.
												onMouseDown={(e) => {
													if (e.shiftKey) e.preventDefault();
												}}
												onClick={(e) => {
													shift.current = e.shiftKey;
												}}
												onCheckedChange={(v) => toggle(key, v === true)}
											/>
										</td>
									)}
									{columns.map(({ column, at }, i) => {
										const content = column.cell(row);
										const inner =
											i === 0 && link
												? cloneElement(link, {
														className: cn(
															link.props.className as string | undefined,
															LINK,
														),
														children: content,
														...(busy
															? { tabIndex: -1, "aria-disabled": true }
															: {}),
													})
												: content;
										// What a narrow screen shows under the first cell.
										const details =
											i === 0
												? folded.flatMap((f) => {
														const value = f.column.cell(row);
														const empty = f.column.isEmpty
															? f.column.isEmpty(row)
															: isBlank(value);
														return empty ? [] : [{ f, value }];
													})
												: [];
										return (
											<td
												key={column.id}
												className={cn(
													"h-11 px-2 py-2 align-middle md:px-3",
													(column.numeric || column.align === "end") &&
														"text-end",
													column.numeric && "whitespace-nowrap tabular-nums",
													column.truncate && "max-w-0",
													i === 0 &&
														!selection &&
														cn("pl-padding-card md:pl-padding-card", tone),
													endPad(i),
													at && CELL_AT[at],
												)}
											>
												{column.truncate ? (
													<span
														className="block truncate"
														title={
															typeof content === "string" ||
															typeof content === "number"
																? String(content)
																: undefined
														}
													>
														{inner}
													</span>
												) : (
													inner
												)}
												{details.length > 0 && (
													<RowDetails wrap until={foldedUntil}>
														{details.map(({ f, value }) => (
															<span
																key={f.column.id}
																className={DETAIL_UNTIL[f.at ?? "md"]}
															>
																{f.column.header}{" "}
																<span className="text-foreground">{value}</span>
															</span>
														))}
													</RowDetails>
												)}
											</td>
										);
									})}
									{actions && (
										<td className="h-11 w-px whitespace-nowrap py-1 pr-[calc(var(--spacing-padding-card)-0.625rem)] pl-1 align-middle">
											<div className="relative z-10 flex items-center justify-end gap-1">
												{actions(row, { busy })}
											</div>
										</td>
									)}
								</MotionTableRow>
							);
						})
					}
				</Body>
				{hasFooter && (
					<tfoot>
						<tr className="border-t font-medium">
							{selection && <td />}
							{columns.map(({ column, at }, i) => (
								<td
									key={column.id}
									className={cn(
										"h-11 px-2 py-2 align-middle md:px-3",
										(column.numeric || column.align === "end") && "text-end",
										column.numeric && "whitespace-nowrap tabular-nums",
										i === 0 &&
											!selection &&
											"pl-padding-card md:pl-padding-card",
										endPad(i),
										at && CELL_AT[at],
									)}
								>
									{column.footer}
								</td>
							))}
							{actions && <td />}
						</tr>
					</tfoot>
				)}
			</table>
		</div>
	);
}

/**
 * The rows of one view. Mounted with the table it staggers them in; mounted for a later view it
 * fades in as one. Either way a row that arrives afterwards is simply there.
 */
function Body({
	entrance,
	keys,
	children,
}: {
	entrance: "stagger" | "fade";
	keys: readonly string[];
	children: (late: (key: string) => boolean) => ReactNode;
}) {
	// Decided once: the table's `mounted` flips right after its first commit.
	const [mode] = useState(entrance);
	// The rows that mounted with this body, and so take its entrance. A row that left and comes
	// back is a late one.
	const born = useRef<Set<string> | null>(null);
	if (born.current === null) {
		born.current = new Set(mode === "stagger" ? keys : []);
	} else if (born.current.size > 0) {
		const now = new Set(keys);
		for (const k of born.current) if (!now.has(k)) born.current.delete(k);
	}
	const firstBorn = born.current;
	const late = (key: string) => !firstBorn.has(key);
	return mode === "stagger" ? (
		<MotionTableBody {...staggerProps(ROW_GAP)}>
			{children(late)}
		</MotionTableBody>
	) : (
		<MotionTableBody
			initial={{ opacity: 0 }}
			animate={{ opacity: 1 }}
			transition={{ duration: 0.15 }}
		>
			{children(late)}
		</MotionTableBody>
	);
}

/** A sortable column's header: its name and which way it sorts. */
function SortButton({
	dir,
	end,
	onClick,
	children,
}: {
	dir: "asc" | "desc" | null;
	end: boolean;
	onClick: () => void;
	children: ReactNode;
}) {
	const Icon =
		dir === "asc" ? ArrowUp : dir === "desc" ? ArrowDown : ChevronsUpDown;
	return (
		<button
			type="button"
			onClick={onClick}
			className={cn(
				"-mx-2 inline-flex h-8 items-center gap-1 rounded-md px-2 font-medium transition-colors hover:bg-primary/15 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
				end && "flex-row-reverse",
				dir && "text-foreground",
			)}
		>
			{children}
			<Icon
				className={cn("size-3.5 shrink-0", !dir && "opacity-60")}
				aria-hidden
			/>
		</button>
	);
}
