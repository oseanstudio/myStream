"use client";

import { motion } from "motion/react";
import { RadioGroup as RadioGroupPrimitive } from "radix-ui";
import type * as React from "react";
import { createContext, forwardRef, useContext } from "react";
import { useAnimation } from "@/animation/provider";
import { useControllableState } from "@/hooks/useControllableState";
import { cn } from "@/lib/utils";
import { useMaterial } from "@/material/provider";
import { useSound } from "@/sound/provider";

// The picked value, so an item can draw its own dot in and out.
const RadioValueContext = createContext<string | null>(null);

/** One of several options, all visible. Arrow keys move the choice; Tab leaves the group. */
function RadioGroup({
	className,
	value,
	defaultValue,
	onValueChange,
	...props
}: React.ComponentProps<typeof RadioGroupPrimitive.Root>) {
	const { play } = useSound("toggle");
	const [current, setCurrent] = useControllableState<string | null>({
		prop: value,
		defaultProp: defaultValue ?? null,
		onChange: (next) => {
			if (next !== null) onValueChange?.(next);
		},
		caller: "RadioGroup",
	});

	return (
		<RadioValueContext.Provider value={current}>
			<RadioGroupPrimitive.Root
				data-slot="radio-group"
				className={cn("grid gap-3", className)}
				value={value}
				defaultValue={defaultValue}
				onValueChange={(next) => {
					setCurrent(next);
					play();
				}}
				{...props}
			/>
		</RadioValueContext.Provider>
	);
}

type RadioItemProps = React.ComponentProps<typeof RadioGroupPrimitive.Item>;
// Drop the DOM drag handlers so they don't collide with motion's drag types.
type MotionSafeRadioItemProps = Omit<
	RadioItemProps,
	"onDrag" | "onDragStart" | "onDragEnd" | "onAnimationStart"
>;

// `motion` gives anything with `whileTap` `tabIndex=0`. The group's roving focus owns it: one tab
// stop for the whole group, so Tab leaves it and the arrows move inside.
const RadioItem = forwardRef<HTMLButtonElement, MotionSafeRadioItemProps>(
	({ tabIndex: _motion, ...props }, ref) => (
		<RadioGroupPrimitive.Item ref={ref} {...props} />
	),
);
RadioItem.displayName = "RadioItem";

const MRadioItem = motion.create(RadioItem);

/** One option. Pair it with a `Label htmlFor` its `id`. */
function RadioGroupItem({ className, ...props }: MotionSafeRadioItemProps) {
	const token = useAnimation("checkbox");
	const mat = useMaterial("checkbox");
	const checked = useContext(RadioValueContext) === props.value;

	return (
		<MRadioItem
			variants={token.variants}
			transition={token.transition}
			whileHover={token.whileHover}
			whileTap={token.whileTap}
			data-slot="radio-group-item"
			className={cn(
				// The checkbox's ring, focus and invalid states on a round box. The resting border is
				// the quiet text colour: the field border is about 1.1:1 on a card.
				"peer relative flex size-4 shrink-0 items-center justify-center rounded-full border border-muted-foreground/70 transition-colors outline-none after:absolute after:-inset-x-3 after:-inset-y-2 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50! aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 dark:bg-input/30 dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40 data-[state=checked]:border-primary",
				mat.enabled && "material-check",
				className,
			)}
			{...props}
		>
			<RadioGroupPrimitive.Indicator forceMount asChild>
				<motion.span
					data-slot="radio-group-indicator"
					className="size-2 rounded-full bg-primary"
					initial={false}
					animate={{ scale: checked ? 1 : 0 }}
					transition={{ type: "spring", bounce: 0, duration: 0.25 }}
				/>
			</RadioGroupPrimitive.Indicator>
		</MRadioItem>
	);
}

export { RadioGroup, RadioGroupItem };
