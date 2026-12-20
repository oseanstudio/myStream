"use client";
import { Check, Copy } from "lucide-react";
import { type FC, useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";

export type CodeBlockProps = {
	/** The code to display (and copy). */
	children: string;
	/** Show a copy-to-clipboard button in the top-right corner. */
	copy?: boolean;
	/** The copy button's `aria-label`, before and after a copy. Defaults are English. */
	labels?: { copy: string; copied: string };
	className?: string;
};

const CodeBlock: FC<CodeBlockProps> = ({
	children,
	copy = false,
	labels = { copy: "Copy to clipboard", copied: "Copied" },
	className,
}) => {
	const [copied, setCopied] = useState(false);
	const resetRef = useRef<ReturnType<typeof setTimeout> | null>(null);

	useEffect(
		() => () => {
			if (resetRef.current) clearTimeout(resetRef.current);
		},
		[],
	);

	const onCopy = async () => {
		try {
			await navigator.clipboard.writeText(children);
			setCopied(true);
			if (resetRef.current) clearTimeout(resetRef.current);
			resetRef.current = setTimeout(() => setCopied(false), 1500);
		} catch {
			// Clipboard unavailable (permissions / insecure context) — ignore.
		}
	};

	return (
		<div data-slot="code-block" className={cn("relative", className)}>
			<pre className="overflow-x-auto rounded-lg bg-neutral-accent p-3 font-mono text-main text-xs">
				<code>{children}</code>
			</pre>
			{copy && (
				<button
					type="button"
					aria-label={copied ? labels.copied : labels.copy}
					onClick={onCopy}
					className="absolute top-1.5 right-1.5 rounded-md p-1.5 text-secondary transition-colors hover:bg-neutral-highlight/40 hover:text-main"
				>
					{copied ? (
						<Check className="size-3.5 text-success" aria-hidden="true" />
					) : (
						<Copy className="size-3.5" aria-hidden="true" />
					)}
				</button>
			)}
		</div>
	);
};

export { CodeBlock };
