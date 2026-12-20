"use client";

import { cn } from "@unom/ui/lib/utils";
import { type FC, useRef, useState } from "react";
import { CHIPS_INPUT, ChipsField } from "../combobox/chips";
import {
	fold,
	type Option,
	type OptionLabels,
	type OptionSearch,
	OptionsPopover,
	useOptions,
} from "../combobox/popup";

export type { Option, OptionLabels, OptionSearch };

export type TagInputLabels = {
	/** Names a tag's remove button, e.g. `(tag) => "Remove " + tag`. */
	remove: (tag: string) => string;
	/** The suggestion popup's lines; needed with `options` or `onSearch`. */
	suggestions?: OptionLabels;
};

/**
 * Free text that becomes a chip: Enter or a comma adds what was typed, a pasted list is split at
 * commas and line breaks, Backspace in an empty field removes the last chip. A tag already
 * there is dropped without a word. Suggestions come from the same search as `Combobox`; a
 * suggestion's `label` is the tag, and Enter takes it only after an arrow key chose it.
 */
export const TagInput: FC<{
	value: readonly string[];
	onChange: (value: string[]) => void;
	/** The most tags. At the limit the field stops taking text; Backspace still removes. */
	max?: number;
	/** The longest tag, in characters. */
	maxLength?: number;
	options?: readonly Option[];
	onSearch?: OptionSearch;
	debounceMs?: number;
	labels: TagInputLabels;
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
	max,
	maxLength,
	options,
	onSearch,
	debounceMs,
	labels,
	size = "default",
	placeholder,
	disabled,
	className,
	...input
}) => {
	const inputRef = useRef<HTMLInputElement>(null);
	const [text, setText] = useState("");
	const full = max !== undefined && value.length >= max;
	const suggest = !!(options || onSearch) && !!labels.suggestions;

	/** Adds each of `raw` that is new and fits; the field empties either way. */
	const add = (...raw: string[]) => {
		const next = [...value];
		for (const r of raw) {
			const tag = r.trim().slice(0, maxLength);
			if (!tag || (max !== undefined && next.length >= max)) continue;
			if (next.some((t) => fold(t) === fold(tag))) continue;
			next.push(tag);
		}
		if (next.length !== value.length) onChange(next);
		setText("");
	};

	const field = useOptions({
		query: text,
		options,
		onSearch,
		debounceMs,
		autoHighlight: false,
		hide: (o) => value.some((t) => fold(t) === fold(o.label)),
		onPick: (row) => {
			if (row.kind === "option") add(row.option.label);
			field.close();
		},
	});
	// At the limit nothing more is taken, so there is nothing to suggest.
	const show = suggest && !full && field.open;

	return (
		<OptionsPopover
			field={{ ...field, open: show }}
			labels={labels.suggestions ?? EMPTY_LABELS}
			selected={() => false}
			className={className}
		>
			<ChipsField
				inputRef={inputRef}
				size={size}
				disabled={disabled}
				chips={value.map((t) => ({ key: t, label: t }))}
				removeLabel={labels.remove}
				onRemove={(t) => onChange(value.filter((x) => x !== t))}
			>
				<input
					{...input}
					{...(suggest
						? {
								...field.aria,
								"aria-expanded": show,
								"aria-controls": show ? field.listId : undefined,
								"aria-activedescendant": show ? field.activeId : undefined,
							}
						: {})}
					ref={inputRef}
					type="text"
					autoComplete="off"
					spellCheck={false}
					disabled={disabled}
					readOnly={full}
					maxLength={maxLength}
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
					onPaste={(e) => {
						const parts = e.clipboardData.getData("text").split(/[,\n]/);
						if (parts.length < 2) return;
						e.preventDefault();
						add(...parts);
					}}
					onKeyDown={(e) => {
						if (show) field.onKeyDown(e);
						if (e.defaultPrevented || e.nativeEvent.isComposing) return;
						if (e.key === "Backspace" && text === "" && value.length > 0)
							onChange(value.slice(0, -1));
						else if (e.key === "," || (e.key === "Enter" && text.trim())) {
							// Enter on an empty field is the form's.
							e.preventDefault();
							add(text);
						}
					}}
					onBlur={() => field.close()}
				/>
			</ChipsField>
		</OptionsPopover>
	);
};

const EMPTY_LABELS: OptionLabels = {
	listbox: "",
	loading: "",
	empty: "",
	error: "",
	retry: "",
};
