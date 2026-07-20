import type { ComponentProps, FC } from "react";
import { cn } from "@/lib/utils";

/** Block-level loading placeholder. Size it via className. */
const Skeleton: FC<ComponentProps<"div">> = ({ className, ...props }) => (
	<div
		data-slot="skeleton"
		aria-hidden="true"
		className={cn("animate-pulse rounded-card bg-neutral-accent/60", className)}
		{...props}
	/>
);

/** Text-line loading placeholder — one line of body copy. */
const SkeletonText: FC<ComponentProps<"div">> = ({ className, ...props }) => (
	<div
		data-slot="skeleton-text"
		aria-hidden="true"
		className={cn(
			"h-4 animate-pulse rounded-md bg-neutral-accent/60",
			className,
		)}
		{...props}
	/>
);

export { Skeleton, SkeletonText };
