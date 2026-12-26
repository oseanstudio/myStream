"use client";

import { cn } from "@unom/ui/lib/utils";
import { ArrowLeft } from "lucide-react";
import { motion } from "motion/react";
import {
	cloneElement,
	type FC,
	isValidElement,
	type ReactElement,
	type ReactNode,
} from "react";
import { ROW } from "../stagger";

const BACK =
	"inline-flex items-center gap-1.5 rounded-sm text-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

/**
 * A page's title, its one-line purpose and the page-wide actions: the first block of the page's
 * `gap-card` column, and one slot of its cadence.
 */
export const PageHeader: FC<{
	title: ReactNode;
	/** The page's purpose in one sentence, under the title. */
	hint?: ReactNode;
	/** Page-wide actions, at the trailing edge. */
	actions?: ReactNode;
	/** The caller's link to the page above (`<Link to=…>Invoices</Link>`); it gets the arrow. */
	back?: ReactNode;
	/** Badges beside the title, e.g. a document's status. */
	meta?: ReactNode;
	/**
	 * `false` draws the title at once, outside the page's cadence. The server's HTML then shows it
	 * before any script runs, which a page read by strangers wants.
	 */
	entrance?: boolean;
	className?: string;
}> = ({ title, hint, actions, back, meta, entrance = true, className }) => (
	// Without variants a motion element is a plain `div`, and takes no turn in the page's entrance.
	<motion.div
		variants={entrance ? ROW : undefined}
		className={cn("flex flex-col gap-2", className)}
	>
		{back &&
			(isValidElement(back) ? (
				<div>
					{cloneElement(
						back as ReactElement<{ className?: string; children?: ReactNode }>,
						{
							className: cn(
								BACK,
								(back as ReactElement<{ className?: string }>).props.className,
							),
							children: (
								<>
									<ArrowLeft className="size-4 shrink-0" aria-hidden />
									{
										(back as ReactElement<{ children?: ReactNode }>).props
											.children
									}
								</>
							),
						},
					)}
				</div>
			) : (
				<div className={BACK}>
					<ArrowLeft className="size-4 shrink-0" aria-hidden />
					{back}
				</div>
			))}
		<div
			className={cn(
				"flex flex-wrap justify-between gap-3",
				hint ? "items-end" : "items-center",
			)}
		>
			<div className="min-w-0 space-y-1">
				<div className="flex flex-wrap items-center gap-x-3 gap-y-1">
					{/* As tall as its line even while the title still loads. */}
					<h1 className="min-h-8 text-2xl font-semibold">{title}</h1>
					{meta}
				</div>
				{hint && (
					<p className="max-w-prose text-sm text-muted-foreground">{hint}</p>
				)}
			</div>
			{actions && (
				<div className="flex flex-wrap items-center gap-1 empty:hidden">
					{actions}
				</div>
			)}
		</div>
	</motion.div>
);
