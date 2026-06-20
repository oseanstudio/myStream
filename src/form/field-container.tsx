import { type HTMLMotionProps, motion } from "motion/react";
import type { ReactNode } from "react";
import { useAnimation } from "@/animation/provider";
import { cn } from "@/lib/utils";

type FieldContainerProps = {
	children: ReactNode;
	variants?: HTMLMotionProps<"div">["variants"];
	transition?: HTMLMotionProps<"div">["transition"];
	className?: string;
};

export const FieldContainer = ({
	children,
	variants,
	transition,
	className,
}: FieldContainerProps) => {
	const token = useAnimation("fieldContainer");
	return (
		<motion.div
			variants={variants ?? token.variants}
			transition={transition ?? token.transition}
			className={cn("py-3 flex flex-col gap-2", className)}
		>
			{children}
		</motion.div>
	);
};
