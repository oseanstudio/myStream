"use client";

import { motion } from "motion/react";
import { Switch as SwitchPrimitive } from "radix-ui";
import type * as React from "react";
import { forwardRef } from "react";
import { useControllableState } from "@/hooks/useControllableState";
import { cn } from "@/lib/utils";
import { useMaterial } from "@/material/provider";
import { useSound } from "@/sound/provider";

type SwitchRootProps = React.ComponentProps<typeof SwitchPrimitive.Root>;
// Drop the DOM drag handlers so they don't collide with motion's drag types.
type MotionSafeSwitchRootProps = Omit<
	SwitchRootProps,
	"onDrag" | "onDragStart" | "onDragEnd" | "onAnimationStart"
>;

const SwitchRoot = forwardRef<HTMLButtonElement, MotionSafeSwitchRootProps>(
	(props, ref) => <SwitchPrimitive.Root ref={ref} {...props} />,
);
SwitchRoot.displayName = "SwitchRoot";

const MSwitchRoot = motion.create(SwitchRoot);

function Switch({
	className,
	onCheckedChange,
	checked,
	defaultChecked,
	...props
}: MotionSafeSwitchRootProps) {
	const { play } = useSound("toggle");
	const mat = useMaterial("switch");
	const [, setState] = useControllableState<boolean>({
		prop: checked,
		defaultProp: defaultChecked ?? false,
		onChange: onCheckedChange,
		caller: "Switch",
	});

	return (
		<MSwitchRoot
			checked={checked}
			defaultChecked={defaultChecked}
			onCheckedChange={(next) => {
				setState(next);
				play();
			}}
			data-slot="switch"
			className={cn(
				// justify flips with data-state; the motion thumb's `layout` spring
				// animates the resulting position change.
				"peer inline-flex h-6 w-10 shrink-0 cursor-pointer items-center justify-start rounded-full bg-neutral-accent p-0.5 transition-colors outline-none focus-visible:ring-3 focus-visible:ring-accent/50 disabled:cursor-not-allowed disabled:opacity-50 data-[state=checked]:justify-end data-[state=checked]:bg-brand",
				mat.enabled && "material-check",
				className,
			)}
			{...props}
		>
			<SwitchPrimitive.Thumb asChild>
				<motion.span
					layout
					transition={{ type: "spring", stiffness: 500, damping: 30 }}
					data-slot="switch-thumb"
					className="pointer-events-none block size-5 rounded-full bg-neutral shadow-sm"
				/>
			</SwitchPrimitive.Thumb>
		</MSwitchRoot>
	);
}

export { Switch };
