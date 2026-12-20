"use client";

import { cn } from "@unom/ui/lib/utils";
import { Circle } from "lucide-react";
import { motion } from "motion/react";
import type { ComponentType, FC, ReactNode } from "react";
import { ROW, ROW_GAP, staggerProps } from "../stagger";

export type TimelineTone = "default" | "info" | "success" | "warn" | "error";

export type TimelineEvent = {
	id: string;
	/** When it happened: a `Date`, epoch milliseconds, or an ISO string. */
	at: Date | number | string;
	title: ReactNode;
	body?: ReactNode;
	/** Who did it, as the app names them. */
	actor?: string;
	/** A lucide icon; a small circle without one. */
	icon?: ComponentType<{ className?: string }>;
	tone?: TimelineTone;
};

const TONE: Record<TimelineTone, string> = {
	default: "bg-muted text-muted-foreground",
	info: "bg-primary/15 text-primary",
	success: "bg-success/15 text-success",
	warn: "bg-warning/15 text-warning",
	error: "bg-destructive/15 text-destructive",
};

// Seconds in each unit, largest first; the first one the gap reaches is the unit shown.
const UNITS = [
	["year", 31_557_600],
	["month", 2_629_800],
	["week", 604_800],
	["day", 86_400],
	["hour", 3_600],
	["minute", 60],
] as const;

/** "3 days ago", "in 2 hours", "now": the gap from `now` to `at`, in `locale`'s words. */
export function formatRelative(
	at: Date | number | string,
	now: Date | number = Date.now(),
	locale?: string,
) {
	const seconds = (new Date(at).getTime() - new Date(now).getTime()) / 1000;
	const rtf = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
	for (const [unit, size] of UNITS)
		if (Math.abs(seconds) >= size)
			return rtf.format(Math.trunc(seconds / size), unit);
	return rtf.format(0, "second");
}

/**
 * Dated events, newest first or oldest first as the app sorts them. Each time is a `<time>` with
 * the exact moment in `dateTime` and on hover, and reads as a relative text ("3 days ago").
 * `now` fixes the clock for the relative text; `locale` picks the language of both.
 */
export const Timeline: FC<{
	events: readonly TimelineEvent[];
	/** Names the list, e.g. "History". */
	label: string;
	locale?: string;
	now?: Date | number;
	className?: string;
}> = ({ events, label, locale, now, className }) => {
	const exact = new Intl.DateTimeFormat(locale, {
		dateStyle: "medium",
		timeStyle: "short",
	});
	return (
		<motion.ol
			{...staggerProps(ROW_GAP)}
			aria-label={label}
			className={cn("flex flex-col", className)}
		>
			{events.map((e, i) => {
				const Icon = e.icon ?? Circle;
				const date = new Date(e.at);
				const last = i === events.length - 1;
				return (
					<motion.li
						key={e.id}
						variants={ROW}
						className={cn("relative flex gap-3", !last && "pb-6")}
					>
						<span
							aria-hidden
							className={cn(
								"relative z-10 grid size-8 shrink-0 place-items-center rounded-full",
								TONE[e.tone ?? "default"],
							)}
						>
							<Icon className={e.icon ? "size-4" : "size-2"} />
						</span>
						{!last && (
							<span
								aria-hidden
								className="absolute top-9 bottom-1 left-4 w-px -translate-x-1/2 bg-border"
							/>
						)}
						<div className="min-w-0 flex-1 space-y-1 pt-1">
							<p className="text-sm font-medium">{e.title}</p>
							{e.body && (
								<div className="text-sm text-muted-foreground">{e.body}</div>
							)}
							<p className="text-xs text-muted-foreground">
								{e.actor && <span>{e.actor} · </span>}
								{!Number.isNaN(date.getTime()) && (
									<time
										dateTime={date.toISOString()}
										title={exact.format(date)}
										// The relative text reads the clock: server and browser may differ.
										suppressHydrationWarning
									>
										{formatRelative(date, now, locale)}
									</time>
								)}
							</p>
						</div>
					</motion.li>
				);
			})}
		</motion.ol>
	);
};
