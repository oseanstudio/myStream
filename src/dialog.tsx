"use client";

import { type HTMLMotionProps, motion } from "motion/react";
import { Dialog as DialogPrimitive } from "radix-ui";
import type * as React from "react";
import { useAnimation } from "@/animation/provider";
import { Button } from "@/button";
import { cn } from "@/lib/utils";
import { useMaterial } from "@/material/provider";

function Dialog({
	...props
}: React.ComponentProps<typeof DialogPrimitive.Root>) {
	return <DialogPrimitive.Root data-slot="dialog" {...props} />;
}

function DialogTrigger({
	...props
}: React.ComponentProps<typeof DialogPrimitive.Trigger>) {
	return <DialogPrimitive.Trigger data-slot="dialog-trigger" {...props} />;
}

function DialogPortal({
	...props
}: React.ComponentProps<typeof DialogPrimitive.Portal>) {
	return <DialogPrimitive.Portal data-slot="dialog-portal" {...props} />;
}

function DialogClose({
	...props
}: React.ComponentProps<typeof DialogPrimitive.Close>) {
	return <DialogPrimitive.Close data-slot="dialog-close" {...props} />;
}

function DialogOverlay({
	className,
	...props
}: React.ComponentProps<typeof DialogPrimitive.Overlay>) {
	return (
		<DialogPrimitive.Overlay
			data-slot="dialog-overlay"
			className={cn(
				"data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0",
				"fixed inset-0 z-100 bg-black/50 backdrop-blur-lg",
				className,
			)}
			{...props}
		/>
	);
}

function DialogContent({
	className,
	children,
	showCloseButton = true,
	style,
	...props
}: React.ComponentProps<typeof DialogPrimitive.Content> & {
	showCloseButton?: boolean;
}) {
	const mat = useMaterial("dialog");
	const active = !!mat.enabled;
	return (
		<DialogPrimitive.Content
			data-slot="dialog-content"
			data-material={active ? "neutral" : undefined}
			style={
				active
					? ({
							"--mat-base": "var(--neutral)",
							"--mat-radius": "var(--radius-card)",
							...style,
						} as React.CSSProperties)
					: style
			}
			className={cn(
				"rounded-card text-main",
				// Always paint an opaque panel; the material layers on top when enabled.
				// Without the non-material fallback the modal is transparent in games
				// that don't mount a MaterialProvider.
				active
					? "material relative"
					: "border border-main/15 bg-neutral shadow-xl",
				className,
			)}
			{...props}
		>
			{active && (
				<span className="material-fx" aria-hidden="true">
					<i className="material-sheen" />
					<i className="material-spot" />
				</span>
			)}
			{children}
		</DialogPrimitive.Content>
	);
}

const MDialogContent = motion.create(DialogContent);

type AnimatedDialogContentProps = React.ComponentProps<typeof DialogContent> &
	HTMLMotionProps<"div">;

function AnimatedDialogContent({
	variants,
	transition,
	whileHover,
	whileTap,
	...props
}: AnimatedDialogContentProps) {
	const token = useAnimation("dialog");
	return (
		<MDialogContent
			variants={variants ?? token.variants}
			transition={transition ?? token.transition}
			whileHover={whileHover ?? token.whileHover}
			whileTap={whileTap ?? token.whileTap}
			{...props}
		/>
	);
}

function DialogHeader({ className, ...props }: React.ComponentProps<"div">) {
	return (
		<div
			data-slot="dialog-header"
			className={cn("flex flex-col gap-2 text-center sm:text-left", className)}
			{...props}
		/>
	);
}

function DialogFooter({
	className,
	showCloseButton = false,
	children,
	...props
}: React.ComponentProps<"div"> & {
	showCloseButton?: boolean;
}) {
	return (
		<div
			data-slot="dialog-footer"
			className={cn(
				"flex flex-col-reverse gap-2 sm:flex-row sm:justify-end",
				className,
			)}
			{...props}
		>
			{children}
			{showCloseButton && (
				<DialogPrimitive.Close asChild>
					<Button variant="outline">Close</Button>
				</DialogPrimitive.Close>
			)}
		</div>
	);
}

function DialogTitle({
	className,
	...props
}: React.ComponentProps<typeof DialogPrimitive.Title>) {
	return (
		<DialogPrimitive.Title
			data-slot="dialog-title"
			className={cn("text-lg leading-none font-semibold", className)}
			{...props}
		/>
	);
}

function DialogDescription({
	className,
	...props
}: React.ComponentProps<typeof DialogPrimitive.Description>) {
	return (
		<DialogPrimitive.Description
			data-slot="dialog-description"
			className={cn("text-muted-foreground text-sm", className)}
			{...props}
		/>
	);
}

export {
	AnimatedDialogContent,
	Dialog,
	DialogClose,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogOverlay,
	DialogPortal,
	DialogTitle,
	DialogTrigger,
};
