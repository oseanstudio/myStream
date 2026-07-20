"use client";

import { ease } from "@unom/style";
import { AnimatedButton, Button } from "@unom/ui/button";
import { InputText } from "@unom/ui/form/input-text";
import { cn } from "@unom/ui/lib/utils";
import { Plus, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { type ReactNode, useEffect, useRef, useState } from "react";

export type PathListEditorProps<T> = {
	items: ReadonlyArray<T>;
	onChange: (items: ReadonlyArray<T>) => void;
	/** Lens onto the item's path string (the mono text input per row). */
	path: {
		get: (item: T) => string;
		set: (item: T, value: string) => T;
		placeholder?: string;
	};
	/** Builds the item appended by the add button (seeded with ""). */
	makeItem: (path: string) => T;
	/** Extra per-row controls, rendered between the input and remove. */
	renderExtras?: (
		item: T,
		index: number,
		update: (next: T) => void,
	) => ReactNode;
	addLabel?: string;
	/** Rendered when there are no rows (e.g. an `<EmptyState>`). */
	empty?: ReactNode;
	className?: string;
};

/**
 * Generic editable row list around a path string per item — scan folders,
 * watch dirs, exclude globs. Controlled: hand it `items` + `onChange` and it
 * emits the next array on every edit/add/remove.
 */
export function PathListEditor<T>({
	items,
	onChange,
	path,
	makeItem,
	renderExtras,
	addLabel = "Add",
	empty,
	className,
}: PathListEditorProps<T>) {
	// Stable per-row keys so AnimatePresence exits the row that actually left,
	// not whichever index fell off the end. T carries no id (and may not even
	// be an object), so identity lives here: removals splice their key in the
	// handler; appends grow a fresh tail key during render (idempotent, so
	// Strict Mode's double render converges).
	const nextKey = useRef(0);
	const keysRef = useRef<number[]>([]);
	const keys = keysRef.current;
	while (keys.length < items.length) {
		keys.push(nextKey.current);
		nextKey.current += 1;
	}
	if (keys.length > items.length) keys.length = items.length;

	// Rows added after mount enter without the initial stagger delay.
	const [mounted, setMounted] = useState(false);
	useEffect(() => {
		setMounted(true);
	}, []);

	const updateAt = (index: number, next: T) =>
		onChange(items.map((item, i) => (i === index ? next : item)));
	const remove = (index: number) => {
		keysRef.current.splice(index, 1);
		onChange(items.filter((_, i) => i !== index));
	};
	const add = () => onChange([...items, makeItem("")]);

	return (
		<div className={cn("flex flex-col gap-3", className)}>
			{items.length === 0 && empty}
			<AnimatePresence>
				{items.map((item, index) => (
					<motion.div
						key={keys[index] ?? index}
						layout
						initial={{ opacity: 0, x: -20 }}
						animate={{ opacity: 1, x: 0 }}
						exit={{ opacity: 0, x: 20 }}
						transition={{
							...ease.quint(0.8).out,
							delay: mounted ? 0 : index * 0.06,
						}}
						className="flex items-center gap-2"
					>
						<InputText
							value={path.get(item)}
							placeholder={path.placeholder}
							aria-label="Path"
							onChange={(e) => updateAt(index, path.set(item, e.target.value))}
							className="min-w-0 flex-1 font-mono"
						/>
						{renderExtras?.(item, index, (next) => updateAt(index, next))}
						<Button
							variant="ghost"
							size="icon"
							aria-label="Remove"
							onClick={() => remove(index)}
						>
							<X aria-hidden="true" />
						</Button>
					</motion.div>
				))}
			</AnimatePresence>
			<div>
				<AnimatedButton variant="outline" onClick={add}>
					<Plus aria-hidden="true" />
					{addLabel}
				</AnimatedButton>
			</div>
		</div>
	);
}
