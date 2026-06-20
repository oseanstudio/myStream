"use client";

import { Tabs as TabsPrimitive } from "radix-ui";
import type * as React from "react";

import { cn } from "@/lib/utils";
import { useMaterial } from "@/material/provider";

function Tabs({
	className,
	...props
}: React.ComponentProps<typeof TabsPrimitive.Root>) {
	return (
		<TabsPrimitive.Root
			data-slot="tabs"
			className={cn("flex flex-col gap-4", className)}
			{...props}
		/>
	);
}

// Mobile-first default: when triggers don't fit, the list scrolls
// horizontally instead of wrapping. Wrapping made the background pill
// (bg-neutral-accent) lag behind the second row and looked broken. Set
// `w-full` plus `[&>button]:flex-1` on the list itself if you want the
// desktop "equal-width" layout — the new defaults are scroll-friendly.
//
// Scrollbar is hidden so the row feels like a native tab strip; users
// know they can swipe because the active tab scrolls into view (Radix
// does this automatically) and adjacent triggers stay partially visible
// at the edge.
function TabsList({
	className,
	...props
}: React.ComponentProps<typeof TabsPrimitive.List>) {
	const mat = useMaterial("tabs");
	return (
		<TabsPrimitive.List
			data-slot="tabs-list"
			className={cn(
				"bg-neutral-accent text-secondary flex h-input-height w-fit max-w-full items-center justify-start rounded-lg p-[3px] overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden",
				mat.enabled && "material-tablist",
				className,
			)}
			{...props}
		/>
	);
}

function TabsTrigger({
	className,
	...props
}: React.ComponentProps<typeof TabsPrimitive.Trigger>) {
	const mat = useMaterial("tabs");
	return (
		<TabsPrimitive.Trigger
			data-slot="tabs-trigger"
			className={cn(
				"data-[state=active]:bg-neutral data-[state=active]:text-main data-[state=active]:shadow-sm focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px] inline-flex h-[calc(var(--spacing-input-height)-6px)] shrink-0 items-center justify-center gap-1.5 rounded-md border border-transparent px-3 py-1 text-sm font-medium whitespace-nowrap transition-[color,box-shadow] outline-none disabled:pointer-events-none disabled:opacity-50",
				mat.enabled && "material-tab",
				className,
			)}
			{...props}
		/>
	);
}

function TabsContent({
	className,
	...props
}: React.ComponentProps<typeof TabsPrimitive.Content>) {
	return (
		<TabsPrimitive.Content
			data-slot="tabs-content"
			className={cn(
				"flex-1 outline-none focus-visible:ring-ring/50 focus-visible:ring-[3px] rounded-md",
				className,
			)}
			{...props}
		/>
	);
}

export { Tabs, TabsContent, TabsList, TabsTrigger };
