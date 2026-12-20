"use client";

import { InputText } from "@unom/ui/form/input-text";
import { ChevronsUpDown, X } from "lucide-react";
import {
	type ComponentProps,
	type FC,
	type ReactNode,
	useRef,
	useState,
} from "react";
import {
	type Option,
	type OptionLabels,
	type OptionSearch,
	OptionsPopover,
	useOptions,
} from "./popup";

export type { Option, OptionLabels, OptionSearch };

export type ComboboxLabels = OptionLabels & {
	/** Names the button that empties the field, e.g. "Clear customer". */
	clear: string;
};

export type ComboboxProps = {
	/** The chosen option's `value`, or null. */
	value: string | null;
	onChange: (value: string | null, option: Option | null) => void;
	/** A fixed list, filtered as the person types. */
	options?: readonly Option[];
	/**
	 * The search, in place of `options`: asked for the first options when the popup opens and for
	 * each pause in typing. The latest answer wins and a replaced request is aborted.
	 */
	onSearch?: OptionSearch;
	debounceMs?: number;
	/** The option `value` names, when it is not in `options` yet (a record loaded with the page). */
	selected?: Option | null;
	/** Adds a `Create "text"` row; the app makes the thing and sets `value`. */
	onCreate?: (text: string) => void;
	labels: ComboboxLabels;
	/** Text at the foot of the popup: a count, a hint. Not a control; focus stays in the field. */
	footer?: ReactNode;
	size?: "default" | "sm";
	/** Submitted with a native form: the `value`. */
	name?: string;
	className?: string;
} & Omit<
	ComponentProps<"input">,
	| "value"
	| "defaultValue"
	| "onChange"
	| "size"
	| "type"
	| "role"
	| "className"
	| "name"
>;

/**
 * One choice from a list that may be long or live on a server. A text field that opens a
 * listbox: Down and Up move through it, Home and End jump, Enter chooses, Escape closes, and
 * typing narrows it. The popup paints above dialogs.
 */
export const Combobox: FC<ComboboxProps> = ({
	value,
	onChange,
	options,
	onSearch,
	debounceMs,
	selected,
	onCreate,
	labels,
	footer,
	size = "default",
	name,
	className,
	disabled,
	onBlur,
	...input
}) => {
	const inputRef = useRef<HTMLInputElement>(null);
	// What was typed since the popup opened; null shows the chosen option's label instead.
	const [typed, setTyped] = useState<string | null>(null);
	// Every option seen, so a chosen value keeps its label after the list moves on.
	const known = useRef(new Map<string, Option>());
	if (selected) known.current.set(selected.value, selected);
	for (const o of options ?? []) known.current.set(o.value, o);

	const field = useOptions({
		query: typed ?? "",
		options,
		onSearch,
		debounceMs,
		creatable: !!onCreate,
		preferred: value,
		onClose: () => setTyped(null),
		onPick: (row) => {
			if (row.kind === "option") {
				known.current.set(row.option.value, row.option);
				onChange(row.option.value, row.option);
			} else if (row.kind === "create") onCreate?.(row.text);
			field.close();
		},
	});
	for (const o of field.items) known.current.set(o.value, o);

	const current = value == null ? null : (known.current.get(value) ?? null);
	const shown = typed ?? current?.label ?? value ?? "";
	const open = () => {
		if (field.open) return;
		field.setOpen(true);
		// The label is selected, so typing replaces it instead of continuing it.
		if (value != null) inputRef.current?.select();
	};

	return (
		<OptionsPopover
			field={field}
			labels={labels}
			selected={(v) => v === value}
			footer={footer}
			className={className}
		>
			<InputText
				{...input}
				{...field.aria}
				ref={inputRef}
				size={size}
				type="text"
				autoComplete="off"
				spellCheck={false}
				disabled={disabled}
				value={shown}
				className={value != null && !disabled ? "pr-16" : "pr-9"}
				onChange={(e) => {
					setTyped(e.target.value);
					field.setOpen(true);
				}}
				onClick={open}
				onKeyDown={(e) => {
					if (e.key === "ArrowDown" || e.key === "ArrowUp") open();
					field.onKeyDown(e);
				}}
				onBlur={(e) => {
					field.close();
					onBlur?.(e);
				}}
			/>
			{name && <input type="hidden" name={name} value={value ?? ""} />}
			{value != null && !disabled && (
				<button
					type="button"
					aria-label={labels.clear}
					title={labels.clear}
					onClick={() => {
						onChange(null, null);
						inputRef.current?.focus();
					}}
					// 44 px to the finger inside the field.
					className="absolute top-1/2 right-8 grid size-6 -translate-y-1/2 place-items-center rounded-full text-muted-foreground transition-colors before:absolute before:-inset-2.5 hover:bg-primary/15 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
				>
					<X className="size-4" aria-hidden />
				</button>
			)}
			<ChevronsUpDown
				className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-muted-foreground"
				aria-hidden
			/>
		</OptionsPopover>
	);
};
