import { cva, type VariantProps } from "class-variance-authority";
import type * as React from "react";
import { cn } from "@/lib/utils";

const badgeVariants = cva(
	"inline-flex w-fit shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-md border border-transparent font-medium transition-colors [&_svg]:pointer-events-none [&_svg:not([class*='size-'])]:size-3",
	{
		variants: {
			variant: {
				default: "bg-brand/15 text-brand",
				// `--primary` lightens in dark mode where `--brand` stays put.
				primary: "bg-primary/15 text-primary",
				secondary: "bg-secondary/15 text-secondary",
				outline: "border-main/20 text-main",
				success: "bg-success/15 text-success",
				warn: "bg-warn/15 text-warn",
				error: "bg-error/15 text-error",
			},
			size: {
				sm: "px-1.5 py-0.5 text-[0.6875rem] leading-3",
				default: "px-2 py-0.5 text-xs",
			},
		},
		defaultVariants: {
			variant: "default",
			size: "default",
		},
	},
);

export type BadgeProps = React.ComponentProps<"span"> &
	VariantProps<typeof badgeVariants> & {
		/** Leading status dot, tinted via `currentColor`. */
		dot?: boolean;
		/** Pulse the dot (only visible together with `dot`). */
		pulse?: boolean;
	};

function Badge({
	className,
	variant,
	size,
	dot = false,
	pulse = false,
	children,
	...props
}: BadgeProps) {
	return (
		<span
			data-slot="badge"
			className={cn(badgeVariants({ variant, size }), className)}
			{...props}
		>
			{dot && (
				<span
					aria-hidden="true"
					className={cn(
						"size-1.5 rounded-full bg-current",
						pulse && "animate-pulse",
					)}
				/>
			)}
			{children}
		</span>
	);
}

export { Badge, badgeVariants };
