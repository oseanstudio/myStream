"use client";

import { motion } from "motion/react";
import { Checkbox as CheckboxPrimitive } from "radix-ui";
import type * as React from "react";
import { forwardRef } from "react";
import { useAnimation } from "@/animation/provider";
import { useControllableState } from "@/hooks/useControllableState";
import { cn } from "@/lib/utils";
import { useMaterial } from "@/material/provider";
import { useSound } from "@/sound/provider";

type CheckedState = boolean | "indeterminate";

type CheckboxRootProps = React.ComponentProps<typeof CheckboxPrimitive.Root>;
// Drop the DOM drag handlers so they don't collide with motion's drag types.
type MotionSafeCheckboxRootProps = Omit<
	CheckboxRootProps,
	"onDrag" | "onDragStart" | "onDragEnd" | "onAnimationStart"
>;

const CheckboxRoot = forwardRef<HTMLButtonElement, MotionSafeCheckboxRootProps>(
	(props, ref) => <CheckboxPrimitive.Root ref={ref} {...props} />,
);
CheckboxRoot.displayName = "CheckboxRoot";

const MCheckboxRoot = motion.create(CheckboxRoot);

function Checkbox({
	className,
	onCheckedChange,
	checked,
	defaultChecked,
	quiet = false,
	...props
}: MotionSafeCheckboxRootProps & {
	/**
	 * Opt-in: the unchecked border in the quiet text colour (the field border is about 1.1:1 on a
	 * card), and the tick in `--primary-foreground`.
	 */
	quiet?: boolean;
}) {
	const { play } = useSound("toggle");
	const token = useAnimation("checkbox");
	const mat = useMaterial("checkbox");
	const [state, setState] = useControllableState<CheckedState>({
		prop: checked,
		defaultProp: defaultChecked ?? false,
		onChange: onCheckedChange,
		caller: "Checkbox",
	});

	const drawn = state === true || state === "indeterminate";

	return (
		<MCheckboxRoot
			checked={checked}
			defaultChecked={defaultChecked}
			onCheckedChange={(next) => {
				setState(next);
				play();
			}}
			variants={token.variants}
			transition={token.transition}
			whileHover={token.whileHover}
			whileTap={token.whileTap}
			data-slot="checkbox"
			className={cn(
				"peer relative flex size-4 shrink-0 items-center justify-center rounded-sm border border-input transition-colors outline-none group-has-disabled/field:opacity-50 after:absolute after:-inset-x-3 after:-inset-y-2 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50! aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 aria-invalid:aria-checked:border-primary dark:bg-input/30 dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40 data-[state=checked]:border-primary data-[state=checked]:bg-primary data-[state=checked]:text-neutral dark:data-[state=checked]:bg-primary",
				mat.enabled && "material-check",
				quiet &&
					"border-muted-foreground/70 data-[state=checked]:text-primary-foreground",
				className,
			)}
			{...props}
		>
			<CheckboxPrimitive.Indicator
				forceMount
				data-slot="checkbox-indicator"
				className="grid place-content-center text-current"
			>
				<svg
					width="14"
					height="14"
					viewBox="0 0 14 14"
					fill="none"
					stroke="currentColor"
					strokeWidth={2}
					strokeLinecap="round"
					strokeLinejoin="round"
					aria-hidden
				>
					<motion.path
						d="M3 7.5 L6 10.5 L11 4.5"
						initial={false}
						animate={{
							pathLength: drawn ? 1 : 0,
							opacity: drawn ? 1 : 0,
						}}
						transition={{
							pathLength: {
								duration: 0.25,
								ease: [0.65, 0, 0.35, 1],
							},
							opacity: {
								duration: 0.1,
								delay: drawn ? 0 : 0.15,
							},
						}}
					/>
				</svg>
			</CheckboxPrimitive.Indicator>
		</MCheckboxRoot>
	);
}

export { Checkbox };
