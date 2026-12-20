"use client";

import { type HTMLMotionProps, motion } from "motion/react";
import type { FC } from "react";

/** The house cadence, in seconds between sibling cards. */
export const STAGGER_GAP = 0.1;

/** Rows are lighter than cards: a tighter gap, a shorter rise. */
export const ROW_GAP = 0.05;
export const ROW = { from: { opacity: 0, y: 6 }, enter: { opacity: 1, y: 0 } };
/** For a part of a row that arrives after the row: a rise inside it would jolt the line. */
export const FADE = { from: { opacity: 0 }, enter: { opacity: 1 } };

/** Something leaving while the user watches. An object, so the element keeps inheriting. */
export const ROW_EXIT = { opacity: 0, y: 6, transition: { duration: 0.15 } };
export const CARD_EXIT = { opacity: 0, transition: { duration: 0.15 } };

/** Past the tenth sibling the rest arrive with it: a long list must not take seconds to land. */
const CAP = 10;
/** A sibling's delay: `gap` per place before it, up to the cap. For a container of your own. */
export const capped = (gap: number) => (i: number) => Math.min(i, CAP) * gap;

/**
 * The stagger-container contract as props, for a specific element (`motion.ul`).
 * The empty variants are load-bearing: a motion element propagates only the variants it names,
 * so a container without them stops the cascade and its children never animate.
 */
export const staggerProps = (gap: number = STAGGER_GAP) => ({
	variants: { enter: {}, from: {} },
	transition: { delayChildren: capped(gap) },
});

/**
 * Siblings arrive one after another. @unom/ui's Card, Button and Checkbox inherit `from → enter`
 * from the nearest motion ancestor, which owns the timing; `Section` staggers its descendants.
 *
 * - A grid of cards inside a card is its own timing group: wrap it in `<Stagger>`. So is a
 *   toolbar: wrapped, its buttons take one slot of the page's cadence instead of one each.
 * - A group that waits for data mounts inside the loaded branch, with its children. A child
 *   that mounts after its container animated enters alone, at once.
 * - `root` drives `from → enter` itself, for a group with no driving ancestor (a tab panel).
 *   Inside a Section or a card, leave it off, or it runs on its own clock.
 * - A child that names a variant label of its own (`exit="exit"`) stops inheriting; give it an
 *   object instead.
 */
export const Stagger: FC<
	HTMLMotionProps<"div"> & {
		/** Seconds between siblings. */
		gap?: number;
		/** Drive the enter animation instead of inheriting it. */
		root?: boolean;
	}
> = ({ gap, root = false, transition, ...props }) => {
	const base = staggerProps(gap);
	return (
		<motion.div
			{...(root ? { initial: "from", animate: "enter" } : {})}
			variants={base.variants}
			transition={{ ...base.transition, ...transition }}
			{...props}
		/>
	);
};
