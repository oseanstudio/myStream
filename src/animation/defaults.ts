import { ease } from "@unom/style";
import { stagger } from "motion/react";
import type { AnimationTheme, AnimationToken } from "./types";

/** What a sheet slides with when the theme has no `sheet` token. */
export const defaultSheetAnimation: AnimationToken = {
	transition: { type: "spring", bounce: 0, duration: 0.4 },
};

export const defaultAnimationTheme: AnimationTheme = {
	button: {
		variants: {
			enter: { scale: 1, opacity: 1 },
			from: { scale: 0, opacity: 0 },
			exit: { scale: 0.8, opacity: 0 },
		},
		whileHover: { scale: 1.05, opacity: 1 },
		whileTap: { scale: 0.95, opacity: 1 },
		responsiveHover: { minScale: 1.01, maxScale: 1.05, referenceWidth: 80 },
	},
	card: {
		variants: {
			enter: { scale: 1, opacity: 1 },
			from: { scale: 0.8, opacity: 0 },
		},
		transition: ease.quint(0.8).out,
	},
	checkbox: {
		variants: {
			enter: { scale: 1, opacity: 1 },
			from: { scale: 0, opacity: 0 },
		},
		whileHover: { scale: 1.1 },
		whileTap: { scale: 0.9 },
		transition: ease.quint(0.6).out,
	},
	text: {
		variants: {
			enter: { y: 0, opacity: 1 },
			from: { y: 10, opacity: 0 },
		},
		transition: ease.quint(0.8).out,
	},
	fieldContainer: {
		variants: {
			enter: { opacity: 1, y: 0 },
			from: { opacity: 0, y: -20 },
		},
		transition: ease.quint(0.9).out,
	},
	headingIcon: {
		variants: {
			enter: { y: 20, scale: 1, x: -30, rotate: -15 },
			from: { y: 100, scale: 0, x: 0, rotate: 0 },
		},
		transition: ease.quint(2.5).out,
	},
	emptyStateIcon: {
		variants: {
			enter: { scale: 1, y: 0, opacity: 1 },
			from: { scale: 0, y: 10, opacity: 0 },
		},
		transition: ease.quint(0.8).out,
	},
	section: {
		transition: { delayChildren: stagger(0.1) },
		variants: {
			container: {
				enter: {},
				from: {},
				exit: {},
			},
		},
	},
	dialog: {},
	sheet: defaultSheetAnimation,
};
