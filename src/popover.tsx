"use client";

import { Popover as PopoverPrimitive } from "radix-ui";
import type * as React from "react";
import { cn } from "@/lib/utils";

/** A floating panel anchored to its trigger; closes on Escape and on a click outside. */
function Popover({
	...props
}: React.ComponentProps<typeof PopoverPrimitive.Root>) {
	return <PopoverPrimitive.Root data-slot="popover" {...props} />;
}

/** The control that opens the panel. `asChild` hands the role to the child (a `Button`). */
function PopoverTrigger({
	...props
}: React.ComponentProps<typeof PopoverPrimitive.Trigger>) {
	return <PopoverPrimitive.Trigger data-slot="popover-trigger" {...props} />;
}

/** Positions the panel against another element than the trigger (a whole field). */
function PopoverAnchor({
	...props
}: React.ComponentProps<typeof PopoverPrimitive.Anchor>) {
	return <PopoverPrimitive.Anchor data-slot="popover-anchor" {...props} />;
}

/** Closes the panel from inside it. */
function PopoverClose({
	...props
}: React.ComponentProps<typeof PopoverPrimitive.Close>) {
	return <PopoverPrimitive.Close data-slot="popover-close" {...props} />;
}

/**
 * The panel, in a portal on the layer of the select menu, so it opens above a dialog. Stays
 * inside the viewport and scrolls when the space beside its trigger is shorter than it.
 */
function PopoverContent({
	className,
	align = "center",
	sideOffset = 4,
	collisionPadding = 8,
	...props
}: React.ComponentProps<typeof PopoverPrimitive.Content>) {
	return (
		<PopoverPrimitive.Portal>
			<PopoverPrimitive.Content
				data-slot="popover-content"
				align={align}
				sideOffset={sideOffset}
				collisionPadding={collisionPadding}
				className={cn(
					"z-100 w-72 rounded-lg border bg-popover p-4 text-sm text-popover-foreground shadow-md outline-none",
					"max-h-(--radix-popover-content-available-height) max-w-(--radix-popover-content-available-width) overflow-y-auto",
					"origin-(--radix-popover-content-transform-origin) data-[state=open]:animate-in data-[state=closed]:animate-out",
					"data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95",
					"data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2",
					className,
				)}
				{...props}
			/>
		</PopoverPrimitive.Portal>
	);
}

export { Popover, PopoverAnchor, PopoverClose, PopoverContent, PopoverTrigger };
