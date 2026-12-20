import type { TargetAndTransition, Transition, Variants } from "motion/react";

export type ResponsiveHoverConfig = {
	/** Smallest scale delta, applied at large widths. e.g. 1.01 means at most +1%. */
	minScale?: number;
	/** Largest scale delta, applied at the reference width. e.g. 1.05 means at most +5%. */
	maxScale?: number;
	/** Width (px) at which `maxScale` applies. Above this, scale falls off. */
	referenceWidth?: number;
};

export type AnimationToken = {
	variants?: Variants;
	transition?: Transition;
	whileHover?: TargetAndTransition;
	whileTap?: TargetAndTransition;
	/** If present, `whileHover.scale` is replaced with a width-derived value at runtime. */
	responsiveHover?: ResponsiveHoverConfig;
};

export type SectionAnimationToken = {
	transition?: Transition;
	variants?: { container: Variants };
};

export type AnimationTheme = {
	button: AnimationToken;
	card: AnimationToken;
	checkbox: AnimationToken;
	text: AnimationToken;
	fieldContainer: AnimationToken;
	headingIcon: AnimationToken;
	emptyStateIcon: AnimationToken;
	section: SectionAnimationToken;
	dialog: AnimationToken;
	/**
	 * `transition` is the slide in; `variants` (`from`, `enter`, `exit`) replace the slide itself.
	 * A theme that leaves it out gets `defaultSheetAnimation`.
	 */
	sheet?: AnimationToken;
};

export type PartialAnimationTheme = {
	[K in keyof AnimationTheme]?: Partial<AnimationTheme[K]>;
};
