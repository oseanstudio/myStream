"use client";

import { cn } from "@unom/ui/lib/utils";
import type { FC, ReactNode, RefObject } from "react";
import { FilterChip } from "../filter-bar";

/** The input inside a chips field: bare, so the box around it draws the field. */
export const CHIPS_INPUT =
	"min-w-24 flex-1 bg-transparent py-0.5 text-sm outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed";

/**
 * A field box that holds chips and, after them, an input (`children`). It looks like
 * `InputText` and grows by lines as chips are added.
 */
export const ChipsField: FC<{
	chips: readonly { key: string; label: string }[];
	/** Names a chip's remove button, e.g. `(label) => "Remove " + label`. */
	removeLabel: (label: string) => string;
	onRemove: (key: string) => void;
	size?: "default" | "sm";
	disabled?: boolean;
	inputRef: RefObject<HTMLInputElement | null>;
	className?: string;
	children: ReactNode;
}> = ({
	chips,
	removeLabel,
	onRemove,
	size = "default",
	disabled,
	inputRef,
	className,
	children,
}) => (
	// biome-ignore lint/a11y/noStaticElementInteractions: a click on the box's padding focuses the input, which is the control.
	// biome-ignore lint/a11y/useKeyWithClickEvents: the input has the keyboard.
	<div
		onClick={(e) => {
			if (e.target === e.currentTarget) inputRef.current?.focus();
		}}
		className={cn(
			"flex w-full flex-wrap items-center gap-1.5 rounded-md border border-input bg-transparent px-2 py-1 shadow-sm transition-colors focus-within:ring-1 focus-within:ring-ring",
			size === "sm" ? "min-h-9" : "min-h-input-height",
			disabled && "cursor-not-allowed opacity-50",
			className,
		)}
	>
		{chips.map((c) => (
			<FilterChip
				key={c.key}
				label={c.label}
				className="h-6 max-w-48 pl-2.5 text-xs"
				{...(disabled
					? {}
					: {
							onRemove: () => {
								onRemove(c.key);
								inputRef.current?.focus();
							},
							labels: { remove: removeLabel },
						})}
			/>
		))}
		{children}
	</div>
);
