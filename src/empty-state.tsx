"use client";
import type { LucideIcon } from "lucide-react";
import { motion } from "motion/react";
import type { FC, ReactNode } from "react";
import { useAnimation } from "@/animation/provider";
import { cn } from "@/lib/utils";

export type EmptyStateProps = {
	/** Lucide icon component rendered above the title. */
	icon?: LucideIcon;
	title: string;
	description?: string;
	/** Call-to-action rendered below the description (e.g. a Button). */
	action?: ReactNode;
	variant?: "default" | "error";
	className?: string;
};

const EmptyState: FC<EmptyStateProps> = ({
	icon: Icon,
	title,
	description,
	action,
	variant = "default",
	className,
}) => {
	const iconToken = useAnimation("emptyStateIcon");
	const textToken = useAnimation("text");

	return (
		<motion.div
			initial="from"
			animate="enter"
			transition={{ staggerChildren: 0.08 }}
			data-slot="empty-state"
			className={cn(
				"flex flex-col items-center justify-center gap-2 rounded-card border-2 border-dashed px-6 py-10 text-center",
				variant === "error" ? "border-error/40 bg-error/5" : "border-main/15",
				className,
			)}
		>
			{Icon && (
				<motion.div
					variants={iconToken.variants}
					transition={iconToken.transition}
					className={cn(
						"mb-1",
						variant === "error" ? "text-error" : "text-secondary",
					)}
				>
					<Icon className="size-8" aria-hidden="true" />
				</motion.div>
			)}
			<motion.h3
				variants={textToken.variants}
				transition={textToken.transition}
				className={cn(
					"font-medium",
					variant === "error" ? "text-error" : "text-main",
				)}
			>
				{title}
			</motion.h3>
			{description && (
				<motion.p
					variants={textToken.variants}
					transition={textToken.transition}
					className="max-w-[40ch] text-secondary text-sm"
				>
					{description}
				</motion.p>
			)}
			{action && (
				<motion.div
					variants={textToken.variants}
					transition={textToken.transition}
					className="mt-2"
				>
					{action}
				</motion.div>
			)}
		</motion.div>
	);
};

export { EmptyState };
