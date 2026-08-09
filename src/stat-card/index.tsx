"use client";

import { AnimateNumber } from "@unom/ui/animate-number";
import { useAnimation } from "@unom/ui/animation";
import { cn } from "@unom/ui/lib/utils";
import { cva } from "class-variance-authority";
import type { LucideIcon } from "lucide-react";
import { motion } from "motion/react";
import type { FC, ReactNode } from "react";

export type StatCardTone = "default" | "success" | "warn" | "error";

const valueVariants = cva("text-2xl font-semibold tabular-nums", {
	variants: {
		tone: {
			default: "text-main",
			success: "text-success",
			warn: "text-warn",
			error: "text-error",
		},
	},
	defaultVariants: { tone: "default" },
});

const iconVariants = cva("size-4 shrink-0", {
	variants: {
		tone: {
			default: "text-brand",
			success: "text-success",
			warn: "text-warn",
			error: "text-error",
		},
	},
	defaultVariants: { tone: "default" },
});

export type StatCardProps = {
	label: string;
	/** Numbers roll digit-by-digit via AnimateNumber; nodes render as-is. */
	value: number | ReactNode;
	/** Tiny muted line under the value (e.g. "last 24 h"). */
	hint?: string;
	icon?: LucideIcon;
	tone?: StatCardTone;
	className?: string;
	/**
	 * Makes the card a button — and only then does it lift on hover.
	 *
	 * A scale-on-hover is the web's plainest "you can click this" signal, so a card that lifts
	 * without doing anything is a promise the UI does not keep. This used to be unconditional
	 * while the component had no click handler at all, which meant every stat on every dashboard
	 * invited a click that did nothing.
	 */
	onClick?: () => void;
};

/**
 * A single metric on translucent console chrome. Enters with the card animation token (staggered
 * by the surrounding Section). Interactive only when given an `onClick`, and it looks interactive
 * only when it is.
 */
export const StatCard: FC<StatCardProps> = ({
	label,
	value,
	hint,
	icon: Icon,
	tone = "default",
	className,
	onClick,
}) => {
	const token = useAnimation("card");
	const interactive = onClick !== undefined;
	return (
		<motion.div
			variants={token.variants}
			transition={token.transition}
			whileHover={interactive ? { scale: 1.02 } : undefined}
			whileTap={interactive ? { scale: 0.99 } : undefined}
			onClick={onClick}
			role={interactive ? "button" : undefined}
			tabIndex={interactive ? 0 : undefined}
			onKeyDown={
				interactive
					? (e) => {
							if (e.key === "Enter" || e.key === " ") {
								e.preventDefault();
								onClick();
							}
						}
					: undefined
			}
			className={cn(
				"flex flex-col gap-1 rounded-card bg-neutral/40 p-padding-card ring-1 ring-accent/40",
				interactive &&
					"cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-ring",
				className,
			)}
		>
			<div className="flex items-center justify-between gap-2">
				<span className="text-main/60 text-sm">{label}</span>
				{Icon && <Icon className={iconVariants({ tone })} aria-hidden="true" />}
			</div>
			<div className={valueVariants({ tone })}>
				{typeof value === "number" ? (
					<AnimateNumber>{value}</AnimateNumber>
				) : (
					value
				)}
			</div>
			{hint && <span className="text-main/50 text-xs">{hint}</span>}
		</motion.div>
	);
};
