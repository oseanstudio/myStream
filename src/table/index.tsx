"use client";

// @unom/ui's table parts with the house look: a quiet row hover and a legible head.
import { cn } from "@unom/ui/lib/utils";
import {
	Table,
	TableBody,
	TableCell,
	TableHeader,
	TableHead as UnomTableHead,
	TableRow as UnomTableRow,
} from "@unom/ui/table";
import { motion } from "motion/react";
import { type ComponentProps, forwardRef, type ReactNode } from "react";

/** A row: hovers `bg-muted/50`; `data-state="selected"` fills it. */
const TableRow = forwardRef<
	HTMLTableRowElement,
	ComponentProps<typeof UnomTableRow>
>(({ className, ...props }, ref) => (
	<UnomTableRow
		ref={ref}
		className={cn(
			"hover:bg-muted/50 data-[state=selected]:bg-muted",
			className,
		)}
		{...props}
	/>
));
TableRow.displayName = "TableRow";

/** A column's head, in the quiet text. */
const TableHead = forwardRef<
	HTMLTableCellElement,
	ComponentProps<typeof UnomTableHead>
>(({ className, ...props }, ref) => (
	<UnomTableHead
		ref={ref}
		className={cn("text-muted-foreground", className)}
		{...props}
	/>
));
TableHead.displayName = "TableHead";

/**
 * A table on a phone is a list: a column only a wide screen has room for takes `WIDE`, and its
 * value rides the first cell's `RowDetails` line instead. Nothing scrolls sideways.
 */
const WIDE = "hidden md:table-cell";

const UNTIL = { md: "md:hidden", lg: "lg:hidden", xl: "xl:hidden" } as const;

/**
 * The details line under a row's first cell, below `md`: what the `WIDE` columns carry.
 * `wrap` lays several values out as a wrapping row instead of one truncated line; `until` moves
 * the width it disappears at, for a column that only shows from `lg` or `xl`.
 */
const RowDetails = ({
	children,
	wrap = false,
	until = "md",
	className,
}: {
	children: ReactNode;
	wrap?: boolean;
	until?: keyof typeof UNTIL;
	className?: string;
}) => (
	<span
		className={cn(
			"text-xs font-normal text-muted-foreground",
			wrap ? "flex flex-wrap gap-x-3 gap-y-0.5" : "block truncate",
			UNTIL[until],
			className,
		)}
	>
		{children}
	</span>
);

/** For a body whose rows stagger in: `staggerProps` on the body, `ROW` on each row. */
const MotionTableBody = motion.create(TableBody);
const MotionTableRow = motion.create(TableRow);

export {
	MotionTableBody,
	MotionTableRow,
	RowDetails,
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
	WIDE,
};
