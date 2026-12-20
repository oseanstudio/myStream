import * as React from "react";
import { cn } from "@/lib/utils";
import { type InputSize, InputText } from "./input-text";

type Props = Omit<
	React.ComponentProps<"input">,
	"value" | "onChange" | "type" | "size"
> & {
	value: number;
	onChange: (value: number) => void;
	min?: number;
	max?: number;
	step?: number | string;
	/** Opt-in height, as on `InputText`: `default` or `sm`. A number is the native `size` attribute. */
	size?: InputSize | number;
};

const InputNumber = React.forwardRef<HTMLInputElement, Props>(
	({ value, onChange, min, max, onBlur, onFocus, className, ...rest }, ref) => {
		const [draft, setDraft] = React.useState<string>(String(value));
		const [focused, setFocused] = React.useState(false);

		React.useEffect(() => {
			if (!focused && String(value) !== draft) {
				setDraft(String(value));
			}
		}, [value, focused, draft]);

		const commit = (raw: string) => {
			if (raw === "" || raw === "-") return;
			const parsed = Number(raw);
			if (!Number.isFinite(parsed)) return;
			if (min !== undefined && parsed < min) return;
			if (max !== undefined && parsed > max) return;
			if (parsed !== value) onChange(parsed);
		};

		return (
			<InputText
				ref={ref}
				type="number"
				inputMode="numeric"
				// The spinner arrows are drawn by the BROWSER, not by us — and a control with no
				// declared `color-scheme` gets painted for a light UI, so on a dark palette they are
				// near-black arrows on a near-black field and read as missing entirely. Declaring the
				// scheme is what makes the UA repaint them; nothing in our own CSS can reach inside.
				// Arbitrary properties rather than Tailwind's `scheme-*` so this holds regardless of
				// which Tailwind version a consumer builds with.
				className={cn(
					"[color-scheme:light] dark:[color-scheme:dark]",
					className,
				)}
				min={min}
				max={max}
				value={draft}
				onFocus={(e) => {
					setFocused(true);
					onFocus?.(e);
				}}
				onChange={(e) => {
					const next = e.target.value;
					setDraft(next);
					commit(next);
				}}
				onBlur={(e) => {
					setFocused(false);
					const parsed = Number(draft);
					if (draft === "" || !Number.isFinite(parsed)) {
						setDraft(String(value));
					} else {
						let clamped = parsed;
						if (min !== undefined && clamped < min) clamped = min;
						if (max !== undefined && clamped > max) clamped = max;
						setDraft(String(clamped));
						if (clamped !== value) onChange(clamped);
					}
					onBlur?.(e);
				}}
				{...rest}
			/>
		);
	},
);
InputNumber.displayName = "InputNumber";

export { InputNumber };
