"use client";

// @unom/ui ships the dialog SURFACE and leaves placement to the app. `DialogContent` here is that
// surface inside its portal and overlay, centred, with its sections staggered in.
import {
	Dialog,
	DialogClose,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogOverlay,
	DialogPortal,
	DialogContent as DialogSurface,
	DialogTitle,
	DialogTrigger,
} from "@unom/ui/dialog";
import { cn } from "@unom/ui/lib/utils";
import { motion } from "motion/react";
import { Children, type ComponentProps, isValidElement, useState } from "react";
import { ROW, ROW_GAP, Stagger } from "../stagger";

/** The control an open dialog came from; for a menu's entry, the button of that menu. */
const openerOf = (el: Element | null) => {
	const menu = el?.closest("[role=menu]")?.getAttribute("aria-labelledby");
	return menu ? document.getElementById(menu) : (el as HTMLElement | null);
};

const Surface = ({
	className,
	children,
	onCloseAutoFocus,
	...props
}: ComponentProps<typeof DialogSurface>) => {
	// Read as the dialog mounts: a field with `autoFocus` takes the focus right after.
	const [opener] = useState(() => openerOf(document.activeElement));
	return (
		<DialogSurface
			className={cn(
				"fixed left-1/2 top-1/2 z-100 flex max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] max-w-lg -translate-x-1/2 -translate-y-1/2 flex-col gap-4 overflow-y-auto p-6",
				"data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95",
				className,
			)}
			onCloseAutoFocus={(e) => {
				onCloseAutoFocus?.(e);
				if (!e.defaultPrevented) opener?.focus();
			}}
			{...props}
		>
			{/* `root`: a portal sits outside every page cascade. `contents` keeps each section a
			    flex item of the surface, so its gap still spaces them. */}
			<Stagger root gap={ROW_GAP} className="contents">
				{Children.toArray(children).map((child, i) => (
					<motion.div
						key={isValidElement(child) ? (child.key ?? i) : i}
						variants={ROW}
					>
						{child}
					</motion.div>
				))}
			</Stagger>
		</DialogSurface>
	);
};

/** The centred surface. It gives the focus back to what opened it, with or without a trigger. */
const DialogContent = (props: ComponentProps<typeof DialogSurface>) => (
	<DialogPortal>
		<DialogOverlay />
		<Surface {...props} />
	</DialogPortal>
);

export {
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
