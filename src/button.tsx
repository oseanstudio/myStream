import { cva, type VariantProps } from "class-variance-authority";
import { type MotionProps, motion } from "motion/react";
import { Slot } from "radix-ui";
import type * as React from "react";
import type { ComponentProps, CSSProperties, FC } from "react";
import { useAnimation } from "@/animation/provider";
import { useResponsiveHover } from "@/animation/use-responsive-hover";
import { cn } from "@/lib/utils";
import { useMaterial } from "@/material/provider";
import type { MaterialPreset } from "@/material/types";
import { isWebkit, useSpecular } from "@/material/use-specular";
import { useSound } from "@/sound/provider";

const buttonVariants = cva(
	"inline-flex items-center no-underline justify-center gap-2 whitespace-nowrap rounded-button text-sm font-medium transition-color disabled:pointer-events-none disabled:opacity-50! [&_svg]:pointer-events-none [&_svg:not([class*='size-'])]:size-4 shrink-0 [&_svg]:shrink-0 outline-none focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px] aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 aria-invalid:border-destructive",
	{
		variants: {
			variant: {
				default:
					"bg-primary text-neutral dark:text-main dark:text-neutral shadow-xs hover:bg-primary/90",
				destructive:
					"bg-error text-white shadow-xs hover:bg-destructive/90 focus-visible:ring-destructive/20 dark:focus-visible:ring-destructive/40 dark:bg-destructive/60",
				outline:
					"border bg-background shadow-xs hover:bg-accent/40 hover:text-accent-foreground dark:bg-input/30 dark:border-input dark:hover:bg-input/50",
				secondary:
					"bg-primary/25 text-secondary-foreground shadow-xs hover:bg-primary/50 ",
				ghost:
					"hover:bg-accent hover:text-accent-foreground dark:hover:bg-accent/50",
				link: "text-primary underline-offset-4 hover:underline",
				success:
					"bg-success text-main dark:text-neutral shadow-xs hover:bg-success/90",
				accent:
					"bg-accent text-main dark:text-neutral shadow-xs hover:bg-accent/90",
			},
			size: {
				default: "h-9 px-4 py-2 has-[>svg]:px-3",
				sm: "h-8 gap-1.5 px-3 has-[>svg]:px-2.5",
				lg: "h-10 font-medium text-md px-6 has-[>svg]:px-4",
				input: "h-input-height px-4 py-2 has-[>svg]:px-3",
				icon: "size-9",
			},
			// Opt-in: outline and ghost hover with a primary wash and main text instead of the
			// accent, which pairs light text with a pale fill on a light page.
			wash: { true: "", false: "" },
		},
		compoundVariants: [
			{
				variant: ["outline", "ghost"],
				wash: true,
				className: "hover:bg-primary/15 hover:text-main",
			},
		],
		defaultVariants: {
			variant: "default",
			size: "default",
			wash: false,
		},
	},
);

/**
 * Default variant → material preset mapping. `solid` = full glossy fill,
 * `neutral` = subtle gloss that keeps the border/ring, `none` = no material.
 * Override per-game via the MaterialProvider token (`variants`/`preset`).
 */
const BUTTON_PRESETS: Record<string, MaterialPreset> = {
	default: "solid",
	destructive: "solid",
	secondary: "neutral",
	outline: "neutral",
	ghost: "none",
	link: "none",
	success: "solid",
	accent: "solid",
};

/** Solid-preset variants whose `--mat-base` isn't `--primary`. */
const SOLID_MAT_BASE: Record<string, string> = {
	destructive: "var(--error)",
	success: "var(--success)",
	accent: "var(--accent)",
};

function Button({
	className,
	variant,
	size,
	wash,
	onClick,
	onMouseEnter,
	onMouseLeave,
	onPointerMove,
	onPointerLeave,
	asChild = false,
	children,
	style,
	...props
}: React.ComponentProps<"button"> &
	VariantProps<typeof buttonVariants> & {
		asChild?: boolean;
	}) {
	const Comp = asChild ? Slot.Root : "button";

	const { play: playClick } = useSound("click");
	const { play: playHover } = useSound("hover");

	const material = useMaterial("button");
	const v = variant ?? "default";
	const preset: MaterialPreset =
		material.preset ?? material.variants?.[v] ?? BUTTON_PRESETS[v] ?? "solid";
	// Slot (asChild) expects a single child, so material (which adds the fx layer)
	// only applies to the real <button>.
	const active = !!material.enabled && !asChild && preset !== "none";
	// Don't pointer-track on WebKit: moving `.material-spot` inside the blurred
	// fx layer forces Safari to re-rasterise the blur on the CPU every mouse move
	// (a big hover-perf hit) and also trips the live-blur repaint artifact. Safari
	// gets a static spot — same as cards. Chromium/Firefox still track.
	const track = active && !isWebkit() && (material.trackPointer ?? true);
	const spec = useSpecular(track);

	const matBase =
		preset === "neutral"
			? "var(--neutral)"
			: (SOLID_MAT_BASE[v] ?? "var(--primary)");

	return (
		<Comp
			data-slot="button"
			data-material={active ? preset : undefined}
			className={cn(
				buttonVariants({ variant, size, wash }),
				active && "material relative",
				active && preset === "neutral" && "text-main dark:text-main",
				// Consumer className LAST so its utilities win conflicts (e.g. a
				// `position` override is not clobbered by the material's `relative`).
				className,
			)}
			style={
				active
					? ({
							"--mat-base": matBase,
							"--mat-radius": "var(--radius-button)",
							...style,
						} as CSSProperties)
					: style
			}
			onClick={(e) => {
				onClick?.(e);
				playClick();
			}}
			onMouseEnter={(e) => {
				playHover();
				onMouseEnter?.(e);
			}}
			onPointerMove={
				track
					? (e) => {
							onPointerMove?.(e);
							spec.onPointerMove(e);
						}
					: onPointerMove
			}
			onPointerLeave={
				track
					? (e) => {
							onPointerLeave?.(e);
							spec.onPointerLeave(e);
						}
					: onPointerLeave
			}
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
	);
}

const MButton = motion.create(Button);

const AnimatedButton: FC<ComponentProps<typeof Button> & MotionProps> = ({
	variants,
	transition,
	whileHover,
	whileTap,
	...props
}) => {
	const token = useAnimation("button");
	const { ref, scale } = useResponsiveHover<HTMLButtonElement>(
		token.responsiveHover,
	);

	const resolvedHover =
		whileHover ??
		(token.responsiveHover ? { ...token.whileHover, scale } : token.whileHover);

	return (
		<MButton
			variants={variants ?? token.variants}
			transition={transition ?? token.transition}
			whileHover={resolvedHover}
			whileTap={whileTap ?? token.whileTap}
			{...(token.responsiveHover && !props.ref ? { ref } : {})}
			{...props}
		/>
	);
};

export { AnimatedButton, Button, buttonVariants };
