"use client";

import { Button } from "@unom/ui/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogOverlay,
	DialogPortal,
	DialogTitle,
	DialogTrigger,
} from "@unom/ui/dialog";
import { Spinner } from "@unom/ui/spinner";
import { type FC, type ReactNode, useState } from "react";

export type ConfirmDialogProps = {
	/** Uncontrolled usage: a node that opens the dialog on click. */
	trigger?: ReactNode;
	/** Controlled usage: pass `open` + `onOpenChange` instead of `trigger`. */
	open?: boolean;
	onOpenChange?: (open: boolean) => void;
	title: string;
	description?: string;
	confirmLabel?: string;
	cancelLabel?: string;
	/** Style the confirm button as destructive (delete-style actions). */
	destructive?: boolean;
	/**
	 * Invoked on confirm. Returning a promise puts the dialog into a pending
	 * state (buttons disabled, spinner in the confirm button); it closes when
	 * the promise resolves and stays open — re-enabled — when it rejects, so
	 * the caller can surface the error and the user can retry.
	 */
	onConfirm: () => void | Promise<void>;
};

/** A confirm/cancel dialog over @unom/ui's dialog primitives. */
export const ConfirmDialog: FC<ConfirmDialogProps> = ({
	trigger,
	open,
	onOpenChange,
	title,
	description,
	confirmLabel = "Confirm",
	cancelLabel = "Cancel",
	destructive = false,
	onConfirm,
}) => {
	const [pending, setPending] = useState(false);
	const [uncontrolledOpen, setUncontrolledOpen] = useState(false);
	const isOpen = open ?? uncontrolledOpen;

	const setOpen = (next: boolean) => {
		// While the confirm handler is in flight the dialog is locked: neither
		// Escape, the overlay, nor the cancel button may close it.
		if (pending) return;
		setUncontrolledOpen(next);
		onOpenChange?.(next);
	};

	const confirm = async () => {
		setPending(true);
		try {
			await onConfirm();
		} catch {
			// Rejection = keep the dialog open and re-enable the buttons; the
			// caller surfaces the error (toast, inline, …).
			setPending(false);
			return;
		}
		setPending(false);
		setUncontrolledOpen(false);
		onOpenChange?.(false);
	};

	return (
		<Dialog open={isOpen} onOpenChange={setOpen}>
			{trigger && <DialogTrigger asChild>{trigger}</DialogTrigger>}
			<DialogPortal>
				<DialogOverlay />
				<DialogContent
					// Radix warns when the described-by target is missing; opt out
					// explicitly when there is no description.
					{...(description ? {} : { "aria-describedby": undefined })}
					className="fixed top-1/2 left-1/2 z-100 grid w-full max-w-md -translate-x-1/2 -translate-y-1/2 gap-4 p-padding-card data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95 data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95"
				>
					<DialogHeader>
						<DialogTitle>{title}</DialogTitle>
						{description && (
							<DialogDescription className="text-main/60">
								{description}
							</DialogDescription>
						)}
					</DialogHeader>
					<DialogFooter>
						<Button
							variant="ghost"
							disabled={pending}
							onClick={() => setOpen(false)}
						>
							{cancelLabel}
						</Button>
						<Button
							variant={destructive ? "destructive" : "default"}
							disabled={pending}
							onClick={() => void confirm()}
							className="min-w-24"
						>
							{pending ? <Spinner className="size-4" /> : confirmLabel}
						</Button>
					</DialogFooter>
				</DialogContent>
			</DialogPortal>
		</Dialog>
	);
};
