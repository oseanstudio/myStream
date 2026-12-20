"use client";

import { XIcon } from "lucide-react";
import {
	AnimatePresence,
	type HTMLMotionProps,
	motion,
	useReducedMotion,
	type Variants,
} from "motion/react";
import { Dialog as DialogPrimitive } from "radix-ui";
import type * as React from "react";
import { createContext, useContext } from "react";
import { defaultSheetAnimation } from "@/animation/defaults";
import { useAnimation } from "@/animation/provider";
import { useControllableState } from "@/hooks/useControllableState";
import { cn } from "@/lib/utils";

type SheetSide = "right" | "left" | "bottom";
type SheetSize = "default" | "lg" | "xl";

// The panel outlives `open` by its exit, so the content has to know the state itself.
const SheetOpenContext = createContext(false);

/** A panel that slides in from an edge, over the page. A dialog underneath: modal, focus kept inside. */
function Sheet({
	open: openProp,
	defaultOpen,
	onOpenChange,
	...props
}: React.ComponentProps<typeof DialogPrimitive.Root>) {
	const [open, setOpen] = useControllableState<boolean>({
		prop: openProp,
		defaultProp: defaultOpen ?? false,
		onChange: onOpenChange,
		caller: "Sheet",
	});
	return (
		<SheetOpenContext.Provider value={open}>
			<DialogPrimitive.Root
				data-slot="sheet"
				open={open}
				onOpenChange={setOpen}
				{...props}
			/>
		</SheetOpenContext.Provider>
	);
}

/** The control that opens the sheet. `asChild` hands the role to the child (a `Button`). */
function SheetTrigger({
	...props
}: React.ComponentProps<typeof DialogPrimitive.Trigger>) {
	return <DialogPrimitive.Trigger data-slot="sheet-trigger" {...props} />;
}

/** Closes the sheet from inside it (a Cancel button). */
function SheetClose({
	...props
}: React.ComponentProps<typeof DialogPrimitive.Close>) {
	return <DialogPrimitive.Close data-slot="sheet-close" {...props} />;
}

const OFFSCREEN: Record<SheetSide, { x?: string; y?: string }> = {
	right: { x: "100%" },
	left: { x: "-100%" },
	bottom: { y: "100%" },
};

const FADE: Variants = {
	from: { opacity: 0 },
	enter: { opacity: 1 },
	exit: { opacity: 0, transition: { duration: 0.15 } },
};

function slide(side: SheetSide): Variants {
	return {
		from: OFFSCREEN[side],
		enter: { x: 0, y: 0 },
		exit: {
			...OFFSCREEN[side],
			transition: { duration: 0.15, ease: "easeIn" },
		},
	};
}

const SIDES: Record<SheetSide, string> = {
	right: "inset-y-0 right-0 h-full w-full border-l",
	left: "inset-y-0 left-0 h-full w-full border-r",
	bottom:
		"inset-x-0 bottom-0 max-h-[calc(100dvh-2rem)] w-full rounded-t-card border-t pb-[max(1.5rem,env(safe-area-inset-bottom))]",
};

const SIZES: Record<SheetSize, string> = {
	default: "max-w-md",
	lg: "max-w-lg",
	xl: "max-w-xl",
};

type SheetContentProps = Omit<
	React.ComponentProps<typeof DialogPrimitive.Content>,
	"asChild" | "forceMount"
> &
	Pick<HTMLMotionProps<"div">, "variants" | "transition"> & {
		/** The edge it slides in from. Default `right`. */
		side?: SheetSide;
		/** How wide a side panel may get: `max-w-md` by default, `lg` or `xl`. A bottom sheet spans the page. */
		size?: SheetSize;
		/** Names the close button; without it there is none (Escape and the backdrop still close). */
		closeLabel?: string;
	};

/** The panel, in a portal with its backdrop. Full height, scrolls when its content is longer. */
function SheetContent({
	side = "right",
	size = "default",
	closeLabel,
	className,
	children,
	variants,
	transition,
	...props
}: SheetContentProps) {
	const open = useContext(SheetOpenContext);
	const reduce = !!useReducedMotion();
	const token = useAnimation("sheet") ?? defaultSheetAnimation;

	return (
		<AnimatePresence>
			{open && (
				<DialogPrimitive.Portal forceMount>
					<DialogPrimitive.Overlay asChild forceMount>
						<motion.div
							data-slot="sheet-overlay"
							className="fixed inset-0 z-100 bg-black/50 backdrop-blur-lg"
							variants={FADE}
							initial="from"
							animate="enter"
							exit="exit"
							transition={{ duration: 0.2 }}
						/>
					</DialogPrimitive.Overlay>
					<DialogPrimitive.Content asChild forceMount {...props}>
						<motion.div
							data-slot="sheet-content"
							data-side={side}
							data-closable={closeLabel ? "" : undefined}
							className={cn(
								"group/sheet fixed z-100 flex flex-col gap-4 overflow-y-auto border-main/15 bg-neutral p-6 text-main shadow-xl outline-none",
								SIDES[side],
								side !== "bottom" && SIZES[size],
								className,
							)}
							// Under reduced motion the panel fades and never moves.
							variants={
								reduce ? FADE : (variants ?? token.variants ?? slide(side))
							}
							initial="from"
							animate="enter"
							exit="exit"
							transition={transition ?? token.transition}
						>
							{children}
							{closeLabel && (
								<DialogPrimitive.Close
									data-slot="sheet-close-button"
									aria-label={closeLabel}
									title={closeLabel}
									className="absolute end-4 top-4 flex size-8 items-center justify-center rounded-md text-muted-foreground transition-colors outline-none hover:bg-primary/15 hover:text-main focus-visible:ring-2 focus-visible:ring-ring"
								>
									<XIcon className="size-4" aria-hidden="true" />
								</DialogPrimitive.Close>
							)}
						</motion.div>
					</DialogPrimitive.Content>
				</DialogPrimitive.Portal>
			)}
		</AnimatePresence>
	);
}

/** Title and description, at the top. Leaves room for the close button when there is one. */
function SheetHeader({ className, ...props }: React.ComponentProps<"div">) {
	return (
		<div
			data-slot="sheet-header"
			className={cn(
				"flex flex-col gap-2 group-data-closable/sheet:pe-8",
				className,
			)}
			{...props}
		/>
	);
}

/** The actions, kept at the bottom edge when the content is short. */
function SheetFooter({ className, ...props }: React.ComponentProps<"div">) {
	return (
		<div
			data-slot="sheet-footer"
			className={cn(
				"mt-auto flex flex-col-reverse gap-2 sm:flex-row sm:justify-end",
				className,
			)}
			{...props}
		/>
	);
}

/** Names the sheet for a screen reader; every sheet needs one. */
function SheetTitle({
	className,
	...props
}: React.ComponentProps<typeof DialogPrimitive.Title>) {
	return (
		<DialogPrimitive.Title
			data-slot="sheet-title"
			className={cn("text-lg leading-none font-semibold", className)}
			{...props}
		/>
	);
}

function SheetDescription({
	className,
	...props
}: React.ComponentProps<typeof DialogPrimitive.Description>) {
	return (
		<DialogPrimitive.Description
			data-slot="sheet-description"
			className={cn("text-sm text-muted-foreground", className)}
			{...props}
		/>
	);
}

export {
	Sheet,
	SheetClose,
	SheetContent,
	SheetDescription,
	SheetFooter,
	SheetHeader,
	SheetTitle,
	SheetTrigger,
};
