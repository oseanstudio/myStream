"use client";

import { AnimateNumber } from "@unom/ui/animate-number";
import { cn } from "@unom/ui/lib/utils";
import { cva } from "class-variance-authority";
import {
	ArrowDownRight,
	ArrowRight,
	ArrowUpRight,
	type LucideIcon,
} from "lucide-react";
import type { FC, ReactNode } from "react";
import { Card, CardContent, CardFooter } from "../card";

export type StatCardTone = "default" | "success" | "warn" | "error";

const valueVariants = cva("text-2xl font-semibold tabular-nums", {
	variants: {
		tone: {
			default: "text-foreground",
			success: "text-success",
			warn: "text-warning",
			error: "text-destructive",
		},
	},
	defaultVariants: { tone: "default" },
});

const iconVariants = cva("size-4 shrink-0", {
	variants: {
		tone: {
			default: "text-primary",
			success: "text-success",
			warn: "text-warning",
			error: "text-destructive",
		},
	},
	defaultVariants: { tone: "default" },
});

const trendVariants = cva(
	"inline-flex items-center gap-0.5 text-xs font-medium tabular-nums",
	{
		variants: {
			tone: {
				default: "text-muted-foreground",
				success: "text-success",
				warn: "text-warning",
				error: "text-destructive",
			},
		},
		defaultVariants: { tone: "default" },
	},
);

const TREND_ICON = {
	up: ArrowUpRight,
	down: ArrowDownRight,
	flat: ArrowRight,
} as const;

export type StatCardTrend = {
	/** The change in words or figures, sign included: "+4.2 %", "−3 since Monday". */
	value: string;
	direction: "up" | "down" | "flat";
	/** Whether the change is good news is the caller's call: up is not always green. */
	tone?: StatCardTone;
};

export type StatCardProps = {
	label: string;
	/** Numbers roll digit-by-digit via AnimateNumber; nodes render as-is. */
	value: number | ReactNode;
	/** Tiny muted line under the value (e.g. "last 24 h"). */
	hint?: string;
	icon?: LucideIcon;
	tone?: StatCardTone;
	/** The change since the last period, beside the value. */
	trend?: StatCardTrend;
	/** A last line under the card's body, e.g. a link to the list behind the number. */
	footer?: ReactNode;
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
 * A single metric on the house card. Enters with the card animation (staggered by the
 * surrounding Section). Interactive only when given an `onClick`, and it looks interactive only
 * when it is.
 */
export const StatCard: FC<StatCardProps> = ({
	label,
	value,
	hint,
	icon: Icon,
	tone = "default",
	trend,
	footer,
	className,
	onClick,
}) => {
	const interactive = onClick !== undefined;
	const TrendIcon = trend ? TREND_ICON[trend.direction] : null;
	return (
		<Card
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
				interactive &&
					"cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-ring",
				className,
			)}
		>
			<CardContent className={cn("flex flex-col gap-1", footer && "pb-0")}>
				<div className="flex items-center justify-between gap-2">
					<span className="text-sm text-muted-foreground">{label}</span>
					{Icon && (
						<Icon className={iconVariants({ tone })} aria-hidden="true" />
					)}
				</div>
				<div className="flex flex-wrap items-baseline gap-x-2">
					<div className={valueVariants({ tone })}>
						{typeof value === "number" ? (
							<AnimateNumber>{value}</AnimateNumber>
						) : (
							value
						)}
					</div>
					{trend && TrendIcon && (
						<span className={trendVariants({ tone: trend.tone })}>
							<TrendIcon className="size-3.5 shrink-0" aria-hidden="true" />
							{trend.value}
						</span>
					)}
				</div>
				{hint && <span className="text-xs text-muted-foreground">{hint}</span>}
			</CardContent>
			{footer && (
				<CardFooter className="text-xs text-muted-foreground">
					{footer}
				</CardFooter>
			)}
		</Card>
	);
};
