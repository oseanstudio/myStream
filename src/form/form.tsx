import { cva } from "class-variance-authority";
import { motion } from "motion/react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils.ts";
import { defaultAnimationStagger } from "@/styles/animations.ts";

export const formVariants = cva(cn("py-2 gap-2 max-w-max-form flex flex-col"));

export const Form = ({
	children,
	id,
	onSubmit,
	className,
}: {
	children: ReactNode;
	id?: string;
	onSubmit?: () => void;
	className?: string;
}) => {
	return (
		<motion.form
			id={id}
			onSubmit={(e) => {
				e.preventDefault();
				onSubmit?.();
			}}
			{...defaultAnimationStagger}
			className={cn(formVariants(), className)}
		>
			{children}
		</motion.form>
	);
};
