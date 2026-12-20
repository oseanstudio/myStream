"use client";

import { cn } from "@unom/ui/lib/utils";
import { ChevronsUpDown } from "lucide-react";
import { type FC, type ReactNode, useRef, useState } from "react";
import { CHIPS_INPUT, ChipsField } from "../combobox/chips";
import {
	type Option,
	type OptionLabels,
	type OptionSearch,
	OptionsPopover,
	useOptions,
} from "../combobox/popup";

export type { Option, OptionLabels, OptionSearch };

export type MultiSelectLabels = OptionLabels & {
	/** Names a chip's remove button, e.g. `(label) => "Remove " + label`. */
	remove: (label: string) => string;
};

/**
 * Several choices from a list that may be long or live on a server, as chips in the field. The
 * search is `Combobox`'s: `options` or `onSearch(query, signal)`. A chosen option stays in the
 * list, ticked; choosing it again removes it. Backspace in an empty field removes the last chip.
 */
export const MultiSelect: FC<{
	value: readonly string[];
	onChange: (value: string[]) => void;
	options?: readonly Option[];
	onSearch?: OptionSearch;
	debounceMs?: number;
	/** The options `value` names, when they are not in `options` yet (a record loaded with the page). */
	selected?: readonly Option[];
	onCreate?: (text: string) => void;
	labels: MultiSelectLabels;
	footer?: ReactNode;
	size?: "default" | "sm";
	placeholder?: string;
	disabled?: boolean;
	id?: string;
	className?: string;
	"aria-describedby"?: string;
	"aria-invalid"?: boolean;
}> = ({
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
	placeholder,
	disabled,
	className,
	...input
}) => {
	const inputRef = useRef<HTMLInputElement>(null);
	const [text, setText] = useState("");
	const known = useRef(new Map<string, Option>());
	for (const o of selected ?? []) known.current.set(o.value, o);
	for (const o of options ?? []) known.current.set(o.value, o);

	const toggle = (v: string) =>
		onChange(value.includes(v) ? value.filter((x) => x !== v) : [...value, v]);

	const field = useOptions({
		query: text,
		options,
		onSearch,
		debounceMs,
		creatable: !!onCreate,
		onClose: () => setText(""),
		onPick: (row) => {
			if (row.kind === "option") {
				known.current.set(row.option.value, row.option);
				toggle(row.option.value);
			} else if (row.kind === "create") onCreate?.(row.text);
			// The popup stays open for the next one.
			setText("");
		},
	});
	for (const o of field.items) known.current.set(o.value, o);

	return (
		<OptionsPopover
			field={field}
			labels={labels}
			selected={(v) => value.includes(v)}
			multiple
			footer={footer}
			className={className}
		>
			<ChipsField
				inputRef={inputRef}
				size={size}
				disabled={disabled}
				className="pr-8"
				chips={value.map((v) => ({
					key: v,
					label: known.current.get(v)?.label ?? v,
				}))}
				removeLabel={labels.remove}
				onRemove={toggle}
			>
				<input
					{...input}
					{...field.aria}
					ref={inputRef}
					type="text"
					autoComplete="off"
					spellCheck={false}
					disabled={disabled}
					placeholder={value.length === 0 ? placeholder : undefined}
					value={text}
					className={cn(
						CHIPS_INPUT,
						size === "default" && "text-base md:text-sm",
					)}
					onChange={(e) => {
						setText(e.target.value);
						field.setOpen(true);
					}}
					onClick={() => field.setOpen(true)}
					onKeyDown={(e) => {
						field.onKeyDown(e);
						if (e.key === "Backspace" && text === "" && value.length > 0)
							onChange(value.slice(0, -1));
					}}
					onBlur={() => field.close()}
				/>
			</ChipsField>
			<ChevronsUpDown
				className={cn(
					"pointer-events-none absolute right-3 size-4 text-muted-foreground",
					size === "sm" ? "top-2.5" : "top-4",
				)}
				aria-hidden
			/>
		</OptionsPopover>
	);
};
