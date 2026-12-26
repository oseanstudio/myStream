"use client";

import { cn } from "@unom/ui/lib/utils";
import { Spinner } from "@unom/ui/spinner";
import { ChevronLeft, ChevronRight } from "lucide-react";
import type { FC } from "react";
import { Button } from "../button";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "../select";

export type PaginationLabels = {
	/** Names the landmark, e.g. "Pages". */
	label: string;
	/** The rows in view, e.g. "26–50 of 213". All three are 0 for an empty list. */
	range: (range: { from: number; to: number; total: number }) => string;
	previous: string;
	next: string;
	/** Names the page-size select, e.g. "Rows per page". Needed with `pageSizes`. */
	pageSize?: string;
};

// 44 px to the finger without a taller row.
const HIT = "relative before:absolute before:-inset-1";

/**
 * Pages of a server-driven list: which rows are in view, and the way to the page before and
 * after. The caller holds `page` (1-based) and fetches.
 */
export const Pagination: FC<{
	/** 1-based. */
	page: number;
	pageSize: number;
	/** Rows across all pages. */
	total: number;
	onPage: (next: number) => void;
	/** Offers these page sizes in a select. */
	pageSizes?: readonly number[];
	onPageSize?: (next: number) => void;
	/** Switches both buttons off, e.g. while the next page loads. */
	busy?: boolean;
	labels: PaginationLabels;
	className?: string;
}> = ({
	page,
	pageSize,
	total,
	onPage,
	pageSizes,
	onPageSize,
	busy = false,
	labels,
	className,
}) => {
	const from = total === 0 ? 0 : (page - 1) * pageSize + 1;
	const to = Math.min(page * pageSize, total);
	return (
		<nav
			aria-label={labels.label}
			className={cn(
				"flex flex-wrap items-center justify-between gap-x-4 gap-y-2",
				className,
			)}
		>
			<p className="text-sm text-muted-foreground tabular-nums">
				{labels.range({ from, to, total })}
			</p>
			<div className="ml-auto flex items-center gap-2">
				{pageSizes && onPageSize && (
					<>
						{labels.pageSize && (
							<span className="hidden text-sm text-muted-foreground sm:inline">
								{labels.pageSize}
							</span>
						)}
						<Select
							value={String(pageSize)}
							onValueChange={(v) => onPageSize(Number(v))}
						>
							<SelectTrigger
								block={false}
								size="sm"
								aria-label={labels.pageSize}
								title={labels.pageSize}
								className="tabular-nums"
							>
								<SelectValue />
							</SelectTrigger>
							<SelectContent>
								{pageSizes.map((n) => (
									<SelectItem
										key={n}
										value={String(n)}
										className="tabular-nums"
									>
										{n}
									</SelectItem>
								))}
							</SelectContent>
						</Select>
					</>
				)}
				<Button
					type="button"
					variant="outline"
					size="icon"
					className={HIT}
					aria-label={labels.previous}
					title={labels.previous}
					disabled={busy || page <= 1}
					onClick={() => onPage(page - 1)}
				>
					<ChevronLeft className="size-4" aria-hidden />
				</Button>
				<Button
					type="button"
					variant="outline"
					size="icon"
					className={HIT}
					aria-label={labels.next}
					title={labels.next}
					disabled={busy || to >= total}
					onClick={() => onPage(page + 1)}
				>
					<ChevronRight className="size-4" aria-hidden />
				</Button>
			</div>
		</nav>
	);
};

/** "Load more" under a list that grows instead of paging; gone once nothing is left. */
export const LoadMore: FC<{
	hasMore: boolean;
	busy?: boolean;
	onMore: () => void;
	label: string;
	className?: string;
}> = ({ hasMore, busy = false, onMore, label, className }) =>
	hasMore ? (
		<div className={cn("flex justify-center", className)}>
			<Button
				type="button"
				variant="outline"
				size="sm"
				// Not `disabled` while busy: that would drop the keyboard's place in the list.
				aria-disabled={busy || undefined}
				aria-busy={busy || undefined}
				className={busy ? "opacity-50!" : undefined}
				onClick={busy ? undefined : onMore}
			>
				{busy && <Spinner className="size-4" aria-hidden />}
				{label}
			</Button>
		</div>
	) : null;
