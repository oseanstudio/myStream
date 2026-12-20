"use client";

import { cn } from "@unom/ui/lib/utils";
import { Check } from "lucide-react";
import { motion } from "motion/react";
import type { FC } from "react";
import { FADE, ROW_GAP, staggerProps } from "../stagger";

export type Step = {
	id: string;
	label: string;
	/** One line under the label. */
	description?: string;
};

export type StepperLabels = {
	/** Names the list, e.g. "Progress". */
	list: string;
	/** Read after a finished step's label, e.g. "done". */
	done: string;
	/** Read after the current step's label, e.g. "current step". */
	current: string;
	/** Read after a step not reached yet, e.g. "not started". */
	upcoming: string;
};

/**
 * The steps of a task and where the person is in it: numbered, ticked once done, the current one
 * marked with `aria-current="step"`. Stacked on a phone with a rule down the side; in a row from
 * `sm`. It shows progress and does not navigate.
 */
export const Stepper: FC<{
	steps: readonly Step[];
	/** The id of the current step; `null` when every step is done. */
	current: string | null;
	labels: StepperLabels;
	className?: string;
}> = ({ steps, current, labels, className }) => {
	const at =
		current === null ? steps.length : steps.findIndex((s) => s.id === current);
	return (
		<motion.ol
			{...staggerProps(ROW_GAP)}
			aria-label={labels.list}
			className={cn("flex flex-col sm:flex-row", className)}
		>
			{steps.map((step, i) => {
				const state = i < at ? "done" : i === at ? "current" : "upcoming";
				const last = i === steps.length - 1;
				return (
					<motion.li
						key={step.id}
						variants={FADE}
						aria-current={state === "current" ? "step" : undefined}
						className={cn(
							"relative flex min-w-0 gap-3 sm:flex-1 sm:basis-0 sm:flex-col sm:gap-2 sm:pr-3",
							!last && "pb-6 sm:pb-0",
						)}
					>
						<span
							aria-hidden
							className={cn(
								"grid size-8 shrink-0 place-items-center rounded-full border text-sm font-medium tabular-nums",
								state === "done" &&
									"border-primary bg-primary text-primary-foreground",
								state === "current" &&
									"border-primary bg-primary/10 text-primary",
								state === "upcoming" && "border-input text-muted-foreground",
							)}
						>
							{state === "done" ? <Check className="size-4" /> : i + 1}
						</span>
						<span className="min-w-0 pt-1 sm:pt-0">
							<span
								className={cn(
									"block text-sm font-medium",
									state === "upcoming" && "text-muted-foreground",
								)}
							>
								{step.label}
								<span className="sr-only"> ({labels[state]})</span>
							</span>
							{step.description && (
								<span className="block text-xs text-muted-foreground">
									{step.description}
								</span>
							)}
						</span>
						{!last && (
							<span
								aria-hidden
								className={cn(
									"absolute top-9 bottom-1 left-4 w-px -translate-x-1/2 sm:top-4 sm:right-3 sm:bottom-auto sm:left-11 sm:h-px sm:w-auto sm:translate-x-0",
									state === "done" ? "bg-primary" : "bg-border",
								)}
							/>
						)}
					</motion.li>
				);
			})}
		</motion.ol>
	);
};
