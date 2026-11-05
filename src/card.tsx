import type { VariantProps } from "class-variance-authority";
import { cva } from "class-variance-authority";
import { type HTMLMotionProps, motion } from "motion/react";
import { Slot } from "radix-ui";
import {
	type ComponentProps,
	type CSSProperties,
	forwardRef,
	type HTMLAttributes,
	type ReactNode,
} from "react";
import { useAnimation } from "@/animation/provider";
import { useResponsiveHover } from "@/animation/use-responsive-hover";
import { cn } from "@/lib/utils";
import { useMaterial } from "@/material/provider";
import { CardDepthProvider, useCardRadius } from "./card-context";

const cardVariants = cva(
	`flex flex-col gap-2 ring-2 rounded-card
     transition-colors grow justify-start

    `,
	{
		variants: {
			padding: {
				true: "p-padding-card",
				false: "",
			},
			interactive: {
				false: "",
				true: "hover:bg-accent/30 cursor-pointer",
			},
			colorVariant: {
				default: "bg-neutral",
				accent: "bg-neutral-accent",
			},
			muted: {
				false: "ring-accent",
				true: "ring-accent/50",
			},
			// Opt-in: a 1 px ring at 40%, for cards that sit in a page of other cards.
			ring: {
				default: "",
				soft: "ring-1 ring-accent/40",
			},
		},
		defaultVariants: {
			interactive: false,
			padding: true,
			muted: false,
			colorVariant: "default",
			ring: "default",
		},
	},
);

type CommonCardProps = {
	asChild?: boolean;
	className?: string;
	children: ReactNode;
	style?: HTMLAttributes<unknown>["style"];
} & VariantProps<typeof cardVariants>;

const Card = forwardRef<HTMLDivElement, CommonCardProps>(
	(
		{
			asChild,
			className,
			interactive,
			colorVariant,
			padding,
			muted,
			ring,
			style,
			children,
			...props
		},
		ref,
	) => {
		const material = useMaterial("card");

		const Comp = asChild ? Slot.Root : "div";

		// Inner-most cards "flush" with their parent by subtracting the card
		// padding per nesting level from the outer radius (see useCardRadius);
		// `--radius-card-min` stops it collapsing to zero past 2–3 levels.
		const radius = useCardRadius();

		// Slot (asChild) expects a single child; the fx layer would break it, so
		// material only applies to the real <div>. Cards use a STATIC specular
		// (no pointer tracking) — calmer on large surfaces and sidesteps the
		// WebKit live-blur repaint bug entirely.
		const active = !!material.enabled && !asChild;

		return (
			<CardDepthProvider>
				<Comp
					ref={ref}
					data-material={active ? "neutral" : undefined}
					style={
						{
							borderRadius: radius,
							// Expose the card's depth-aware radius ALWAYS (not only when the
							// material is on) so flush children — media, dropzones — can match
							// it via var(--mat-radius). Without this, games that don't mount a
							// MaterialProvider fall back to the full --radius-card and overhang.
							"--mat-radius": radius,
							...(active
								? {
										"--mat-base":
											colorVariant === "accent"
												? "var(--neutral-accent)"
												: "var(--neutral)",
									}
								: null),
							...style,
						} as CSSProperties
					}
					className={cn(
						cardVariants({ interactive, padding, colorVariant, muted, ring }),
						active &&
							"material material-card relative text-main dark:text-main",
						// Consumer className LAST so its utilities win conflicts — notably
						// `position` (e.g. a `sticky` card must keep sticky, not be
						// overridden by the material's `relative`; sticky still establishes
						// the containing block the fx layer needs).
						className,
					)}
					{...props}
				>
					{active ? (
						<>
							<span className="material-fx" aria-hidden="true">
								<i className="material-sheen" />
								<i className="material-spot" />
							</span>
							{children}
						</>
					) : (
						children
					)}
				</Comp>
			</CardDepthProvider>
		);
	},
);

Card.displayName = "Card";

const MCard = motion.create(Card);

export const AnimatedCard: React.FC<
	CommonCardProps & HTMLMotionProps<"div">
> = ({ variants, transition, whileHover, whileTap, ...props }) => {
	const token = useAnimation("card");
	const { ref, scale } = useResponsiveHover<HTMLDivElement>(
		token.responsiveHover,
	);

	const resolvedHover =
		whileHover ??
		(token.responsiveHover ? { ...token.whileHover, scale } : token.whileHover);

	return (
		<MCard
			variants={variants ?? token.variants}
			// Preserve existing prop-merge semantics: prop transitions
			// spread on top of the token transition.
			transition={{ ...token.transition, ...transition }}
			whileHover={resolvedHover}
			whileTap={whileTap ?? token.whileTap}
			{...(token.responsiveHover && !props.ref ? { ref } : {})}
			{...props}
		/>
	);
};

export default Card;

// One single-variant utility, so a call-site override never half-loses to a responsive pair.
const INSET = "p-padding-card";
// A later part drops its top inset: the one above already supplies the gap.
const INSET_AFTER_SIBLING = `${INSET} [&:not(:first-child)]:pt-0`;

/** The card's parts own its inset; use them inside a card with `padding={false}`. */
export const CardHeader = ({ className, ...props }: ComponentProps<"div">) => (
	<div className={cn("flex flex-col gap-1.5", INSET, className)} {...props} />
);

export const CardTitle = ({ className, ...props }: ComponentProps<"div">) => (
	<div className={cn("font-semibold leading-none", className)} {...props} />
);

export const CardDescription = ({
	className,
	...props
}: ComponentProps<"div">) => (
	<div className={cn("text-sm text-muted-foreground", className)} {...props} />
);

/** Body. `flush` lets content meet the card's edges (a table); never `p-0` from outside. */
export const CardContent = ({
	className,
	flush = false,
	...props
}: ComponentProps<"div"> & { flush?: boolean }) => (
	<div className={cn(!flush && INSET_AFTER_SIBLING, className)} {...props} />
);

export const CardFooter = ({ className, ...props }: ComponentProps<"div">) => (
	<div
		className={cn("flex items-center", INSET_AFTER_SIBLING, className)}
		{...props}
	/>
);

export { cardVariants };
