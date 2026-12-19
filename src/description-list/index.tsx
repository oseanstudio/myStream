import { cn } from "@unom/ui/lib/utils";
import type { FC, ReactNode } from "react";

const COLUMNS = {
	1: "grid-cols-1",
	2: "sm:grid-cols-2",
	3: "sm:grid-cols-2 lg:grid-cols-3",
	4: "grid-cols-2 lg:grid-cols-4",
} as const;

/** Facts about one thing, each a term over its value, in a grid that narrows with the page. */
export const DescriptionList: FC<{
	/** Columns on a wide screen; fewer below. */
	columns?: keyof typeof COLUMNS;
	className?: string;
	children: ReactNode;
}> = ({ columns = 2, className, children }) => (
	<dl className={cn("grid gap-x-8 gap-y-4", COLUMNS[columns], className)}>
		{children}
	</dl>
);

/** One fact: its name over its value. */
export const DescriptionItem: FC<{
	term: ReactNode;
	/** A number or an amount: `tabular-nums`. */
	numeric?: boolean;
	/** Takes the whole row, for a long value or a group of badges. */
	wide?: boolean;
	className?: string;
	children: ReactNode;
}> = ({ term, numeric = false, wide = false, className, children }) => (
	<div className={cn("min-w-0 space-y-1", wide && "col-span-full", className)}>
		<dt className="text-xs text-muted-foreground">{term}</dt>
		<dd className={cn("text-sm break-words", numeric && "tabular-nums")}>
			{children}
		</dd>
	</div>
);
