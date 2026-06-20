"use client";

import { ToggleGroup as ToggleGroupPrimitive } from "radix-ui";
import type * as React from "react";

import { cn } from "@/lib/utils";
import { useMaterial } from "@/material/provider";

/**
 * shadcn-style single/multi ToggleGroup (radix), themed with the unom tokens:
 * a recessed `--neutral-accent` track with a raised `--neutral` active item —
 * matching the Tabs strip. When the game opts into the material it reuses the
 * Tabs material classes (`material-tablist` / `material-tab`). Use for
 * mutually-exclusive segmented filters / view switches.
 */
function ToggleGroup({
	className,
	...props
}: React.ComponentProps<typeof ToggleGroupPrimitive.Root>) {
	const mat = useMaterial("tabs");
	return (
		<ToggleGroupPrimitive.Root
			data-slot="toggle-group"
			className={cn(
				"inline-flex h-input-height w-fit items-center gap-0.5 rounded-lg bg-neutral-accent p-[3px] text-secondary",
				mat.enabled
					? "material-tablist"
					: "shadow-[inset_0_1px_3px_oklch(0_0_0/0.12)]",
				className,
			)}
			{...props}
		/>
	);
}

function ToggleGroupItem({
	className,
	...props
}: React.ComponentProps<typeof ToggleGroupPrimitive.Item>) {
	const mat = useMaterial("tabs");
	return (
		<ToggleGroupPrimitive.Item
			data-slot="toggle-group-item"
			className={cn(
				"inline-flex h-[calc(var(--spacing-input-height)-6px)] shrink-0 items-center justify-center gap-1.5 rounded-md border border-transparent px-3 text-sm font-medium whitespace-nowrap outline-none transition-[color,background-color,box-shadow]",
				"hover:text-main focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50",
				"disabled:pointer-events-none disabled:opacity-50",
				"data-[state=on]:bg-neutral data-[state=on]:text-main data-[state=on]:shadow-sm",
				mat.enabled && "material-tab",
				"[&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
				className,
			)}
			{...props}
		/>
	);
}

export { ToggleGroup, ToggleGroupItem };
