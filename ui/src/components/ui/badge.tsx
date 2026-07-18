// A small shadcn-style badge on the shared tokens (pill, brand/muted/state variants).
import { cva, type VariantProps } from "class-variance-authority";
import type { HTMLAttributes } from "react";
import { cn } from "../../lib/utils.js";

const badgeVariants = cva(
	"inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium transition-colors",
	{
		variants: {
			variant: {
				default: "border-transparent bg-secondary text-secondary-foreground",
				brand: "border-transparent bg-primary/15 text-primary",
				outline: "text-muted-foreground",
				success: "border-success/40 text-success",
				warn: "border-amber-500/40 text-amber-400",
			},
		},
		defaultVariants: { variant: "default" },
	},
);

export interface BadgeProps
	extends HTMLAttributes<HTMLSpanElement>,
		VariantProps<typeof badgeVariants> {}

export const Badge = ({ className, variant, ...props }: BadgeProps) => (
	<span className={cn(badgeVariants({ variant }), className)} {...props} />
);
