import type { ReactNode } from "react";
import { Button } from "@/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogOverlay,
	DialogPortal,
	DialogTitle,
	DialogTrigger,
} from "@/dialog";

/** A dialog that is already open, for stories that must show a popover or tooltip above one. */
export function InDialog({
	title,
	children,
}: {
	title: string;
	children: ReactNode;
}) {
	return (
		<Dialog defaultOpen>
			<DialogTrigger asChild>
				<Button variant="outline">Open dialog</Button>
			</DialogTrigger>
			<DialogPortal>
				<DialogOverlay />
				<DialogContent className="fixed top-1/2 left-1/2 z-100 flex max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] max-w-lg -translate-x-1/2 -translate-y-1/2 flex-col gap-4 overflow-y-auto p-6">
					<DialogHeader>
						<DialogTitle>{title}</DialogTitle>
						<DialogDescription>Layering check</DialogDescription>
					</DialogHeader>
					{children}
				</DialogContent>
			</DialogPortal>
		</Dialog>
	);
}
