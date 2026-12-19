"use client";

import { CheckIcon, ChevronDownIcon, ChevronUpIcon } from "lucide-react";
import { Select as SelectPrimitive } from "radix-ui";
import type * as React from "react";
import { cn } from "@/lib/utils";
import { useMaterial } from "@/material/provider";
import { useSound } from "@/sound/provider";

function Select({
	onOpenChange,
	...props
}: React.ComponentProps<typeof SelectPrimitive.Root>) {
	const { play: playOpen } = useSound("selectOpen");
	const { play: playClose } = useSound("selectClose");

	return (
		<SelectPrimitive.Root
			onOpenChange={(open) => {
				if (open) playOpen();
				else playClose();
				onOpenChange?.(open);
			}}
			data-slot="select"
			{...props}
		/>
	);
}

function SelectGroup({
	...props
}: React.ComponentProps<typeof SelectPrimitive.Group>) {
	return <SelectPrimitive.Group data-slot="select-group" {...props} />;
}

function SelectValue({
	...props
}: React.ComponentProps<typeof SelectPrimitive.Value>) {
	return <SelectPrimitive.Value data-slot="select-value" {...props} />;
}

function SelectTrigger({
	className,
	size = "default",
	block = false,
	children,
	style,
	...props
}: React.ComponentProps<typeof SelectPrimitive.Trigger> & {
	size?: "sm" | "default";
	/** Opt-in: fill the row (`w-full`), as a form field does, instead of hugging the value. */
	block?: boolean;
}) {
	const mat = useMaterial("select");
	return (
		<SelectPrimitive.Trigger
			data-slot="select-trigger"
			data-size={size}
			data-material={mat.enabled ? "neutral" : undefined}
			style={
				mat.enabled
					? ({
							"--mat-base": "var(--neutral)",
							...style,
						} as React.CSSProperties)
					: style
			}
			className={cn(
				// Deliberately the SAME token vocabulary as InputText — a select sits next to text
				// inputs in every form we ship, and the two must not read as different widgets.
				//
				// Three tokens here used to be wrong in a way that only shows on a consumer palette:
				// `border-main` and `ring-main` resolve to the FOREGROUND (near-white in the console
				// theme), so the field wore a near-white border and a 3px near-white focus ring; and
				// `text-secondary` is a SURFACE colour there, so the chevron and the placeholder were
				// painted in a background tone and all but vanished — which is what made this stop
				// looking like a select at all. @unom/ui's own palette happens to make `main` a dark
				// tone, so its Storybook never showed any of it.
				"border-input data-placeholder:text-muted-foreground [&_svg:not([class*='text-'])]:text-muted-foreground",
				"focus-visible:border-ring focus-visible:ring-1 focus-visible:ring-ring",
				"aria-invalid:ring-error/20 dark:aria-invalid:ring-error/40 aria-invalid:border-error",
				"dark:bg-neutral-accent/30 dark:hover:bg-neutral-accent/50 flex w-fit items-center justify-between gap-2 rounded-md",
				"border bg-transparent px-3 py-2 text-sm text-main whitespace-nowrap shadow-sm transition-[color,box-shadow,background-color] outline-none",
				"disabled:cursor-not-allowed disabled:opacity-50 data-[size=default]:h-input-height data-[size=sm]:h-8",
				"*:data-[slot=select-value]:line-clamp-1 *:data-[slot=select-value]:flex *:data-[slot=select-value]:items-center",
				"*:data-[slot=select-value]:gap-2 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
				mat.enabled && "material",
				block && "w-full",
				className,
			)}
			{...props}
		>
			{children}
			<SelectPrimitive.Icon asChild>
				{/* The chevron is the only thing that says "this opens a list" — it carries its own
				    colour (so the trigger's `:not([class*='text-'])` rule leaves it alone) and no
				    opacity knock-down, because at 50% on a muted tone it was invisible. */}
				<ChevronDownIcon className="size-4 shrink-0 text-muted-foreground" />
			</SelectPrimitive.Icon>
		</SelectPrimitive.Trigger>
	);
}

function SelectContent({
	className,
	children,
	position = "item-aligned",
	align = "center",
	style,
	...props
}: React.ComponentProps<typeof SelectPrimitive.Content>) {
	const mat = useMaterial("select");
	return (
		<SelectPrimitive.Portal>
			<SelectPrimitive.Content
				data-slot="select-content"
				data-material={mat.enabled ? "neutral" : undefined}
				style={
					mat.enabled
						? ({
								"--mat-base": "var(--neutral)",
								...style,
							} as React.CSSProperties)
						: style
				}
				className={cn(
					"bg-neutral data-[state=open]:animate-in data-[state=closed]:animate-out p-1",
					"data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95",
					"data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2",
					"data-[side=top]:slide-in-from-bottom-2 relative z-100 max-h-(--radix-select-content-available-height) min-w-32",
					"origin-(--radix-select-content-transform-origin) overflow-x-hidden overflow-y-auto rounded-lg border shadow-md",
					position === "popper" &&
						"data-[side=bottom]:translate-y-1 data-[side=left]:-translate-x-1 data-[side=right]:translate-x-1 data-[side=top]:-translate-y-1",
					mat.enabled && "material",
					className,
				)}
				position={position}
				align={align}
				{...props}
			>
				<SelectScrollUpButton />
				<SelectPrimitive.Viewport
					className={cn(
						"p-1",
						position === "popper" &&
							"h-(--radix-select-trigger-height) w-full min-w-(--radix-select-trigger-width) scroll-my-1",
					)}
				>
					{children}
				</SelectPrimitive.Viewport>
				<SelectScrollDownButton />
			</SelectPrimitive.Content>
		</SelectPrimitive.Portal>
	);
}

function SelectLabel({
	className,
	...props
}: React.ComponentProps<typeof SelectPrimitive.Label>) {
	return (
		<SelectPrimitive.Label
			data-slot="select-label"
			className={cn("text-main px-3 py-1.5 text-xs", className)}
			{...props}
		/>
	);
}

function SelectItem({
	className,
	children,
	onMouseEnter,
	wash = false,
	...props
}: React.ComponentProps<typeof SelectPrimitive.Item> & {
	/** Opt-in: highlight with the primary wash (`bg-primary/15`) instead of the grey. */
	wash?: boolean;
}) {
	const { play } = useSound("hover");

	return (
		<SelectPrimitive.Item
			onMouseEnter={(e) => {
				play();
				onMouseEnter?.(e);
			}}
			data-slot="select-item"
			className={cn(
				"focus:bg-main/25 text-main/75 focus:text-main [&_svg:not([class*='text-'])]:text-main transition-colors",
				"relative flex w-full cursor-default items-center gap-2 rounded-sm py-1.5 pr-8 pl-3",
				"text-sm outline-hidden select-none data-disabled:pointer-events-none data-disabled:opacity-50",
				"[&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4 *:[span]:last:flex",
				"*:[span]:last:items-center *:[span]:last:gap-2",
				wash && "focus:bg-primary/15 focus:text-foreground",
				className,
			)}
			{...props}
		>
			<span
				data-slot="select-item-indicator"
				className="absolute right-2 flex size-3.5 items-center justify-center"
			>
				<SelectPrimitive.ItemIndicator>
					<CheckIcon className="size-4" />
				</SelectPrimitive.ItemIndicator>
			</span>
			<SelectPrimitive.ItemText>{children}</SelectPrimitive.ItemText>
		</SelectPrimitive.Item>
	);
}

function SelectSeparator({
	className,
	...props
}: React.ComponentProps<typeof SelectPrimitive.Separator>) {
	return (
		<SelectPrimitive.Separator
			data-slot="select-separator"
			className={cn("bg-main pointer-events-none -mx-1 my-1 h-px", className)}
			{...props}
		/>
	);
}

function SelectScrollUpButton({
	className,
	...props
}: React.ComponentProps<typeof SelectPrimitive.ScrollUpButton>) {
	return (
		<SelectPrimitive.ScrollUpButton
			data-slot="select-scroll-up-button"
			className={cn(
				"flex cursor-default items-center justify-center py-1",
				className,
			)}
			{...props}
		>
			<ChevronUpIcon className="size-4" />
		</SelectPrimitive.ScrollUpButton>
	);
}

function SelectScrollDownButton({
	className,
	...props
}: React.ComponentProps<typeof SelectPrimitive.ScrollDownButton>) {
	return (
		<SelectPrimitive.ScrollDownButton
			data-slot="select-scroll-down-button"
			className={cn(
				"flex cursor-default items-center justify-center py-1",
				className,
			)}
			{...props}
		>
			<ChevronDownIcon className="size-4" />
		</SelectPrimitive.ScrollDownButton>
	);
}

export {
	Select,
	SelectContent,
	SelectGroup,
	SelectItem,
	SelectLabel,
	SelectScrollDownButton,
	SelectScrollUpButton,
	SelectSeparator,
	SelectTrigger,
	SelectValue,
};
