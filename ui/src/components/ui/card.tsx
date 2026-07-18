// Card — the console's card surface (bg-card, brand-violet ring, rounded-card) as a plain element set,
// on the shared @unom tokens. We skip @unom/ui's AnimatedCard (motion + material) to keep the bundle
// lean; the look matches because the tokens (colour/radius/border) are identical.
import type { HTMLAttributes } from "react";
import { cn } from "../../lib/utils.js";

export const Card = ({
	className,
	...props
}: HTMLAttributes<HTMLDivElement>) => (
	<div
		className={cn(
			"rounded-card border border-border bg-card text-card-foreground shadow-sm ring-1 ring-accent/30",
			className,
		)}
		{...props}
	/>
);

export const CardHeader = ({
	className,
	...props
}: HTMLAttributes<HTMLDivElement>) => (
	<div className={cn("flex flex-col space-y-1.5 p-6", className)} {...props} />
);

export const CardTitle = ({
	className,
	...props
}: HTMLAttributes<HTMLDivElement>) => (
	<h2
		className={cn("font-semibold leading-none tracking-tight", className)}
		{...props}
	/>
);

export const CardDescription = ({
	className,
	...props
}: HTMLAttributes<HTMLDivElement>) => (
	<p className={cn("text-sm text-muted-foreground", className)} {...props} />
);

export const CardContent = ({
	className,
	...props
}: HTMLAttributes<HTMLDivElement>) => (
	<div className={cn("p-6 pt-0", className)} {...props} />
);

export const CardFooter = ({
	className,
	...props
}: HTMLAttributes<HTMLDivElement>) => (
	<div className={cn("flex items-center p-6 pt-0", className)} {...props} />
);
