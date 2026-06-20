"use client";
import { motion, useInView } from "motion/react";
import { createContext, type FC, useRef } from "react";
import { useAnimation } from "@/animation/provider";
import { cn } from "@/lib/utils";
import type { SectionProps } from "./section.types";

export const InViewContext = createContext(false);

const Section: FC<SectionProps> = ({
	children,
	name,
	extraStyles,
	maxWidth = true,
	className,
	extraClassNames,
	threshold = 0,
	height = "fit-content",
	transition,
	noPadding = false,
	variants,
}) => {
	const token = useAnimation("section");
	const resolvedTransition = transition ?? token.transition;
	const resolvedVariants = variants ?? token.variants;
	const ref = useRef<HTMLElement>(null);
	const inView = useInView(ref, { once: true, amount: threshold });

	return (
		<section
			{...(name ? { id: name } : {})}
			ref={ref}
			style={{
				height: height,
				...extraStyles,
			}}
			className={cn(
				"relative w-full",
				noPadding ? "p-0" : "p-main",
				maxWidth ? "max-w-max-section m-auto" : "",
				// `extraClassNames` is the legacy alias; merged in so old
				// callers keep working until they migrate to `className`.
				extraClassNames,
				className,
			)}
		>
			<InViewContext.Provider value={inView}>
				<motion.div
					className="h-full"
					transition={resolvedTransition}
					initial="from"
					animate={inView ? "enter" : "from"}
					exit="exit"
					variants={resolvedVariants?.container}
				>
					{children}
				</motion.div>
			</InViewContext.Provider>
		</section>
	);
};

export default Section;
