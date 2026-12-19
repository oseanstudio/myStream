"use client";

import { ease } from "@unom/style";
import { motion, useReducedMotion } from "motion/react";
import type * as React from "react";
import { cn } from "@/lib/utils";

type ProgressProps = Omit<React.ComponentProps<"div">, "children" | "role"> & {
	/** How far along, from 0 to 1. `null` when that is unknown: the bar then runs on its own. */
	value: number | null;
	/** Names the bar for a screen reader (`aria-label`). */
	label?: string;
};

/** A bar for work in progress: how much is done, or only that something is happening. */
function Progress({ value, label, className, ...props }: ProgressProps) {
	const reduce = useReducedMotion();
	const known = typeof value === "number" && Number.isFinite(value);
	const fraction = known ? Math.min(1, Math.max(0, value)) : 0;
	const percent = Math.round(fraction * 100);

	return (
		<div
			data-slot="progress"
			data-state={
				known ? (fraction === 1 ? "complete" : "loading") : "indeterminate"
			}
			role="progressbar"
			aria-label={label}
			aria-valuemin={0}
			aria-valuemax={100}
			aria-valuenow={known ? percent : undefined}
			className={cn(
				"relative h-2 w-full overflow-hidden rounded-full bg-muted",
				className,
			)}
			{...props}
		>
			{known ? (
				<motion.div
					data-slot="progress-indicator"
					className="size-full rounded-full bg-primary"
					initial={false}
					animate={{ x: `${fraction * 100 - 100}%` }}
					transition={reduce ? { duration: 0 } : ease.quint(0.4).out}
				/>
			) : reduce ? (
				// Reduced motion: nothing travels; the bar breathes in place.
				<motion.div
					data-slot="progress-indicator"
					className="size-full rounded-full bg-primary"
					animate={{ opacity: [0.35, 1, 0.35] }}
					transition={{ duration: 2, ease: "easeInOut", repeat: Infinity }}
				/>
			) : (
				<motion.div
					data-slot="progress-indicator"
					className="h-full w-2/5 rounded-full bg-primary"
					animate={{ x: ["-100%", "250%"] }}
					transition={{ duration: 1.4, ease: "easeInOut", repeat: Infinity }}
				/>
			)}
		</div>
	);
}

export { Progress, type ProgressProps };
