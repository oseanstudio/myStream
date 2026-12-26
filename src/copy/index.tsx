"use client";

import { cn } from "@unom/ui/lib/utils";
import { Check, Copy } from "lucide-react";
import { type FC, type ReactNode, useEffect, useRef, useState } from "react";
import { Button, type ButtonProps } from "../button";

export type CopyLabels = {
	/** Names the button, e.g. "Copy". */
	copy: string;
	/** Said for about two seconds after a copy, e.g. "Copied". */
	copied: string;
};

/** How long the tick stays before the button offers to copy again. */
const FEEDBACK_MS = 2000;

/**
 * Copies `value`. The button answers in place (a tick, and `labels.copied` for a screen reader)
 * and reverts, so a second press reads as feedback too.
 */
export const CopyButton: FC<{
	value: string;
	labels: CopyLabels;
	/** Show the label beside the icon; without it the label is the tooltip. */
	withText?: boolean;
	variant?: ButtonProps["variant"];
	/** After each try: `false` when the browser refused (an insecure origin, a denied prompt). */
	onCopy?: (copied: boolean) => void;
	disabled?: boolean;
	className?: string;
}> = ({
	value,
	labels,
	withText = false,
	variant = "outline",
	onCopy,
	disabled,
	className,
}) => {
	const [copied, setCopied] = useState(false);
	const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
	useEffect(() => () => clearTimeout(timer.current), []);

	const copy = async () => {
		try {
			await navigator.clipboard.writeText(value);
		} catch {
			// The value is on screen or the caller says so: nothing here to interrupt with.
			onCopy?.(false);
			return;
		}
		setCopied(true);
		clearTimeout(timer.current);
		timer.current = setTimeout(() => setCopied(false), FEEDBACK_MS);
		onCopy?.(true);
	};

	return (
		<>
			<Button
				type="button"
				variant={variant}
				size={withText ? "sm" : "icon"}
				aria-label={withText ? undefined : labels.copy}
				title={withText ? undefined : labels.copy}
				disabled={disabled}
				onClick={() => void copy()}
				className={className}
			>
				{copied ? (
					<Check className="size-4 text-success" aria-hidden />
				) : (
					<Copy className="size-4" aria-hidden />
				)}
				{withText && (copied ? labels.copied : labels.copy)}
			</Button>
			<span className="sr-only" aria-live="polite">
				{copied ? labels.copied : ""}
			</span>
		</>
	);
};

/**
 * A read-only value in a monospaced box, with its copy button. One line that truncates (the whole
 * value is the tooltip), or with `multiline` a box that wraps, so a long command shows whole.
 */
export const CopyField: FC<{
	value: string;
	/** Names the value, above the box. */
	label?: ReactNode;
	labels: CopyLabels;
	/** Wrap the value, line breaks kept, and put the button in the box's top corner. */
	multiline?: boolean;
	onCopy?: (copied: boolean) => void;
	className?: string;
}> = ({ value, label, labels, multiline = false, onCopy, className }) => (
	<div className={cn("min-w-0 space-y-1", className)}>
		{label && <p className="text-xs text-muted-foreground">{label}</p>}
		{multiline ? (
			<div className="relative">
				{/* `min-h-11` holds the button when the value is one line. */}
				<pre className="min-h-11 content-center whitespace-pre-wrap wrap-anywhere rounded-md bg-muted py-2.5 ps-3 pe-12 font-mono text-xs">
					{value}
				</pre>
				<CopyButton
					value={value}
					labels={labels}
					onCopy={onCopy}
					className="absolute top-1 end-1"
				/>
			</div>
		) : (
			<div className="flex items-center gap-2">
				<code
					className="min-w-0 flex-1 truncate rounded-md bg-muted px-3 py-2.5 font-mono text-xs"
					title={value}
				>
					{value}
				</code>
				<CopyButton value={value} labels={labels} onCopy={onCopy} />
			</div>
		)}
	</div>
);
