// shadcn-style input + select on the shared tokens, so form controls match the console's inputs.
import type { InputHTMLAttributes, SelectHTMLAttributes } from "react";
import { cn } from "../../lib/utils.js";

const base =
	"flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm transition-colors placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:opacity-50";

export const Input = ({
	className,
	...props
}: InputHTMLAttributes<HTMLInputElement>) => (
	<input className={cn(base, className)} {...props} />
);

export const Select = ({
	className,
	children,
	...props
}: SelectHTMLAttributes<HTMLSelectElement>) => (
	<select className={cn(base, "cursor-pointer", className)} {...props}>
		{children}
	</select>
);
