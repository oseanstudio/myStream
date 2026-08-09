// The plugin's Dialog IS @unom/ui's radix dialog — but @unom/ui ships the SURFACE only and
// leaves placement to the app, exactly like the console's own web/src/components/ui/dialog.tsx
// says. Importing `DialogContent` straight from `@unom/ui/dialog` gets you a bare styled box:
// `position: static`, no padding, no gap, no max-height, and — because it is not wrapped in a
// Portal — it renders INLINE wherever it was declared.
//
// That is what shipped. `GameEditor` is declared inside a library GameCard, so "Edit" opened the
// editor *inside the grid cell*, unpadded and undimmed, shoving the tile apart.
//
// The Portal is not cosmetic here: a GameCard is a `motion.div` with `whileHover={{scale:1.02}}`,
// and a transform on an ancestor makes that ancestor the containing block for `position: fixed`.
// Centring the surface without portalling it out would still have anchored it to the hovered card.
//
// Everything else is re-exported unchanged, so pages keep importing one module.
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
import { X } from "lucide-react";
import type { ComponentProps } from "react";

const DialogContent = ({
	className,
	children,
	// @unom/ui's DialogContent accepts this prop and never renders anything for it, so the
	// close affordance has to live here. Off only for dialogs that own an explicit Cancel.
	showCloseButton = true,
	...props
}: ComponentProps<typeof DialogSurface>) => (
	<DialogPortal>
		<DialogOverlay />
		<DialogSurface
			className={cn(
				"fixed left-1/2 top-1/2 z-100 flex max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] max-w-lg -translate-x-1/2 -translate-y-1/2 flex-col gap-4 overflow-y-auto p-6",
				"data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95",
				className,
			)}
			{...props}
		>
			{children}
			{showCloseButton ? (
				<DialogClose
					aria-label="Close"
					className="absolute right-4 top-4 rounded-sm text-muted-foreground opacity-70 transition-opacity hover:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
				>
					<X className="size-4" />
				</DialogClose>
			) : null}
		</DialogSurface>
	</DialogPortal>
);
DialogContent.displayName = "DialogContent";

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
