"use client";

import { cn } from "@unom/ui/lib/utils";
import { GripVertical } from "lucide-react";
import { Reorder, useDragControls } from "motion/react";
import {
	type ReactNode,
	useId,
	useLayoutEffect,
	useRef,
	useState,
} from "react";
import { FADE, ROW_GAP, staggerProps } from "../stagger";

/** Each sentence gets the row's name, its place (from 1) and the number of rows. */
type Say = (name: string, position: number, total: number) => string;

export type SortableLabels = {
	/** Names a row's handle, e.g. `(name) => "Move " + name`. */
	handle: (name: string) => string;
	/** How the keys work, read with the handle: "Space lifts, arrow keys move, Space drops, Escape cancels." */
	instructions: string;
	/** Said when Space lifts a row. */
	lifted: Say;
	/** Said after each arrow key moves it. */
	moved: Say;
	/** Said when Space drops it. */
	dropped: Say;
	/** Said when Escape puts it back. */
	cancelled: Say;
};

type Lift<T> = { id: string; origin: readonly T[] };

/**
 * A list the person puts in order. Drag a row by its handle, or use the handle as a button:
 * Space lifts the row, Up and Down move it, Space drops it and Escape puts it back. Each step is
 * said in a live region, in the sentences of `labels`. The list is controlled: `onReorder` gets
 * the whole new order at every step.
 */
export function SortableList<T>({
	items,
	getId,
	getName,
	renderItem,
	onReorder,
	labels,
	className,
}: {
	items: readonly T[];
	getId: (item: T) => string;
	/** The row's name for the handle and the announcements. */
	getName: (item: T) => string;
	/** The row's content, beside its handle. */
	renderItem: (item: T, index: number) => ReactNode;
	onReorder: (items: T[]) => void;
	labels: SortableLabels;
	className?: string;
}) {
	const hintId = useId();
	const [lifted, setLifted] = useState<Lift<T> | null>(null);
	const [said, setSaid] = useState("");
	const ids = items.map(getId);
	const byId = new Map(items.map((item) => [getId(item), item]));
	const name = (id: string) => {
		const item = byId.get(id);
		return item === undefined ? id : getName(item);
	};

	const lift = (id: string) => {
		setLifted({ id, origin: items });
		setSaid(labels.lifted(name(id), ids.indexOf(id) + 1, ids.length));
	};
	const move = (id: string, by: -1 | 1) => {
		const from = ids.indexOf(id);
		const to = from + by;
		if (to < 0 || to >= items.length) return;
		const next = [...items];
		const [item] = next.splice(from, 1);
		if (item === undefined) return;
		next.splice(to, 0, item);
		onReorder(next);
		setSaid(labels.moved(name(id), to + 1, ids.length));
	};
	const drop = (id: string, announce = true) => {
		setLifted(null);
		if (announce)
			setSaid(labels.dropped(name(id), ids.indexOf(id) + 1, ids.length));
	};
	const cancel = (id: string) => {
		if (!lifted) return;
		onReorder([...lifted.origin]);
		setLifted(null);
		const at = lifted.origin.findIndex((item) => getId(item) === id);
		setSaid(labels.cancelled(name(id), at + 1, ids.length));
	};

	return (
		<>
			<p id={hintId} className="sr-only">
				{labels.instructions}
			</p>
			<div aria-live="assertive" aria-atomic="true" className="sr-only">
				{said}
			</div>
			<Reorder.Group
				as="ul"
				axis="y"
				values={ids}
				onReorder={(next: string[]) =>
					onReorder(
						next.flatMap((id) => {
							const item = byId.get(id);
							return item === undefined ? [] : [item];
						}),
					)
				}
				{...staggerProps(ROW_GAP)}
				className={cn("flex flex-col gap-2", className)}
			>
				{items.map((item, index) => {
					const id = ids[index] as string;
					return (
						<Row
							key={id}
							id={id}
							name={getName(item)}
							hintId={hintId}
							labels={labels}
							lifted={lifted?.id === id}
							onLift={() => lift(id)}
							onDrop={(announce) => drop(id, announce)}
							onCancel={() => cancel(id)}
							onMove={(by) => move(id, by)}
						>
							{renderItem(item, index)}
						</Row>
					);
				})}
			</Reorder.Group>
		</>
	);
}

function Row({
	id,
	name,
	hintId,
	labels,
	lifted,
	onLift,
	onDrop,
	onCancel,
	onMove,
	children,
}: {
	id: string;
	name: string;
	hintId: string;
	labels: SortableLabels;
	lifted: boolean;
	onLift: () => void;
	onDrop: (announce: boolean) => void;
	onCancel: () => void;
	onMove: (by: -1 | 1) => void;
	children: ReactNode;
}) {
	const controls = useDragControls();
	const handle = useRef<HTMLButtonElement>(null);
	// React moves a reordered row's element in the DOM, which can drop focus from its handle.
	useLayoutEffect(() => {
		if (lifted && document.activeElement !== handle.current)
			handle.current?.focus();
	});
	return (
		<Reorder.Item
			as="li"
			value={id}
			variants={FADE}
			dragListener={false}
			dragControls={controls}
			whileDrag={{ scale: 1.01 }}
			data-lifted={lifted}
			className="relative flex items-center gap-2 rounded-lg border bg-card p-2 data-[lifted=true]:z-10 data-[lifted=true]:ring-2 data-[lifted=true]:ring-ring"
		>
			<button
				ref={handle}
				type="button"
				aria-label={labels.handle(name)}
				aria-describedby={hintId}
				aria-pressed={lifted}
				title={labels.handle(name)}
				onPointerDown={(e) => controls.start(e)}
				// A click with no pointer behind it (`detail` 0) is Space or Enter on the keyboard.
				onClick={(e) => {
					if (e.detail !== 0) return;
					if (lifted) onDrop(true);
					else onLift();
				}}
				onKeyDown={(e) => {
					if (!lifted) return;
					if (e.key === "ArrowUp" || e.key === "ArrowDown") {
						e.preventDefault();
						onMove(e.key === "ArrowUp" ? -1 : 1);
					} else if (e.key === "Escape") {
						// A dialog around the list stays.
						e.preventDefault();
						e.stopPropagation();
						onCancel();
					}
				}}
				onBlur={() => lifted && onDrop(false)}
				// 44 px to the finger; `touch-none` so a touch drag is a drag and not a scroll.
				className="relative grid size-9 shrink-0 cursor-grab touch-none select-none place-items-center rounded-md text-muted-foreground transition-colors before:absolute before:-inset-1 hover:bg-primary/15 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring active:cursor-grabbing aria-pressed:bg-primary/15 aria-pressed:text-foreground"
			>
				<GripVertical className="size-4" aria-hidden />
			</button>
			<div className="min-w-0 flex-1">{children}</div>
		</Reorder.Item>
	);
}
