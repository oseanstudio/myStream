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
};

/**
 * A single metric on translucent console chrome. Enters with the card
 * animation token (staggered by the surrounding Section) and lifts on hover.
 */
export const StatCard: FC<StatCardProps> = ({
	label,
	value,
	hint,
	icon: Icon,
	tone = "default",
	className,
}) => {
	const token = useAnimation("card");
	return (
		<motion.div
			variants={token.variants}
			transition={token.transition}
			whileHover={{ scale: 1.02 }}
			className={cn(
				"flex flex-col gap-1 rounded-card bg-neutral/40 p-padding-card ring-1 ring-accent/40",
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
