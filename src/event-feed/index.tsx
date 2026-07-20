"use client";

import { ease } from "@unom/style";
import { Badge } from "@unom/ui/badge";
import { cn } from "@unom/ui/lib/utils";
import { AnimatePresence, motion } from "motion/react";
import { type FC, type ReactNode, useEffect, useRef } from "react";

export type EventFeedLevel = "info" | "warn" | "error";

export type EventFeedItem = {
	id: string;
	at: number | Date;
	text: string;
	level?: EventFeedLevel;
};

export type EventFeedProps = {
	items: ReadonlyArray<EventFeedItem>;
	/** CSS max-height of the scroll area. */
	maxHeight?: string;
	/** Rendered centered when there are no items. */
	empty?: ReactNode;
	className?: string;
};

const LEVEL_VARIANT = {
	info: "secondary",
	warn: "warn",
	error: "error",
} as const;

const pad = (n: number) => String(n).padStart(2, "0");
const timestamp = (at: number | Date) => {
	const d = at instanceof Date ? at : new Date(at);
	return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
};

/** Scrolled up further than this ⇒ the user is reading; stop auto-sticking. */
const STICK_THRESHOLD_PX = 24;

/**
 * A live event/log column: mono rows of HH:MM:SS timestamp, level dot, text.
 * Auto-sticks to the bottom on new items unless the user has scrolled up.
 */
export const EventFeed: FC<EventFeedProps> = ({
	items,
	maxHeight = "16rem",
	empty,
	className,
}) => {
	const scrollRef = useRef<HTMLDivElement>(null);
	const stickRef = useRef(true);

	useEffect(() => {
		if (items.length === 0) return;
		const el = scrollRef.current;
		if (el && stickRef.current) el.scrollTop = el.scrollHeight;
	}, [items]);

	const onScroll = () => {
		const el = scrollRef.current;
		if (!el) return;
		stickRef.current =
			el.scrollHeight - el.scrollTop - el.clientHeight <= STICK_THRESHOLD_PX;
	};

	return (
		<div
			ref={scrollRef}
			onScroll={onScroll}
			role="log"
			style={{ maxHeight }}
			className={cn("overflow-y-auto font-mono text-sm", className)}
		>
			{items.length === 0 ? (
				empty && (
					<div className="flex min-h-24 items-center justify-center text-main/50">
						{empty}
					</div>
				)
			) : (
				<AnimatePresence>
					{items.map((item) => (
						<motion.div
							key={item.id}
							initial={{ opacity: 0, y: 8 }}
							animate={{ opacity: 1, y: 0 }}
							exit={{ opacity: 0 }}
							transition={ease.quint(0.5).out}
							className="flex items-baseline gap-2 py-0.5"
						>
							<span className="shrink-0 text-main/50 tabular-nums">
								{timestamp(item.at)}
							</span>
							<Badge
								dot
								size="sm"
								variant={LEVEL_VARIANT[item.level ?? "info"]}
								aria-label={item.level ?? "info"}
								className="shrink-0 self-center"
							/>
							<span className="min-w-0 break-words text-main">{item.text}</span>
						</motion.div>
					))}
				</AnimatePresence>
			)}
		</div>
	);
};
