import type { Transition, Variants } from "motion";

export const defaultTransitionCard: Transition = {
	type: "spring",
	stiffness: 200,
	damping: 10,
	mass: 1,
};

export const defaultAnimationStagger = {
	variants: {
		enter: {},
		from: {},
	},
	transition: {
		staggerChildren: 0.1,
	},
};

export const defaultVariantsCard: Variants = {
	enter: { y: 0, opacity: 1 },
	from: { opacity: 0, y: 30 },
};
