import * as React from "react";
import { cn } from "@/lib/utils";
import { useMaterial } from "@/material/provider";
import { useSound } from "@/sound/provider";

export type TextareaProps = React.ComponentProps<"textarea"> & {
	/** Opt-in: the field grows with its content instead of scrolling, up to `maxRows`. */
	autosize?: boolean;
	/** The most rows an `autosize` field grows to; past that it scrolls. Unset, it never stops. */
	maxRows?: number;
};

let fieldSizing: boolean | undefined;

/** Whether the browser sizes the field itself (`field-sizing: content`); then no script measures it. */
function sizesItself(): boolean {
	fieldSizing ??=
		typeof CSS !== "undefined" && CSS.supports("field-sizing", "content");
	return fieldSizing;
}

const useIsomorphicLayoutEffect =
	typeof document === "undefined" ? React.useEffect : React.useLayoutEffect;

const Textarea = React.forwardRef<HTMLTextAreaElement, TextareaProps>(
	(
		{
			className,
			onFocus,
			onInput,
			autosize = false,
			maxRows,
			style,
			value,
			...props
		},
		ref,
	) => {
		const { play } = useSound("focus");
		const mat = useMaterial("input");
		const inner = React.useRef<HTMLTextAreaElement | null>(null);
		// Padding and border in px, read once: `maxRows` counts lines of text, not the box.
		const [chrome, setChrome] = React.useState<number | null>(null);

		const setRef = React.useCallback(
			(el: HTMLTextAreaElement | null) => {
				inner.current = el;
				if (typeof ref === "function") ref(el);
				else if (ref) ref.current = el;
			},
			[ref],
		);

		// Where the browser cannot size the field: one write, one read, one write per change.
		const fit = React.useCallback(() => {
			const el = inner.current;
			if (!el || !autosize || sizesItself()) return;
			el.style.height = "auto";
			el.style.height = `${el.scrollHeight + el.offsetHeight - el.clientHeight}px`;
		}, [autosize]);

		useIsomorphicLayoutEffect(() => {
			const el = inner.current;
			if (!el || !autosize) return;
			if (maxRows !== undefined) {
				const css = getComputedStyle(el);
				setChrome(
					Number.parseFloat(css.paddingTop) +
						Number.parseFloat(css.paddingBottom) +
						Number.parseFloat(css.borderTopWidth) +
						Number.parseFloat(css.borderBottomWidth),
				);
			}
			fit();
		}, [autosize, maxRows, className, value, fit]);

		// A narrower field wraps more lines. Only the fallback needs telling.
		React.useEffect(() => {
			const el = inner.current;
			if (!el || !autosize || sizesItself()) return;
			if (typeof ResizeObserver === "undefined") return;
			let width = el.clientWidth;
			const observer = new ResizeObserver(() => {
				if (el.clientWidth === width) return;
				width = el.clientWidth;
				fit();
			});
			observer.observe(el);
			return () => observer.disconnect();
		}, [autosize, fit]);

		return (
			<textarea
				onFocus={(e) => {
					play();
					onFocus?.(e);
				}}
				onInput={
					autosize
						? (e) => {
								// A controlled field is measured when its value lands.
								if (value === undefined) fit();
								onInput?.(e);
							}
						: onInput
				}
				className={cn(
					"flex min-h-[5rem] w-full rounded-md border border-input bg-transparent px-3 py-2 text-base shadow-sm transition-colors placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 md:text-sm",
					mat.enabled && "material-input",
					autosize && "resize-none field-sizing-content",
					className,
				)}
				style={
					autosize && maxRows !== undefined
						? {
								maxHeight: `calc(${maxRows}lh + ${chrome === null ? "1rem + 2px" : `${chrome}px`})`,
								...style,
							}
						: style
				}
				value={value}
				ref={setRef}
				{...props}
			/>
		);
	},
);
Textarea.displayName = "Textarea";

export { Textarea };
