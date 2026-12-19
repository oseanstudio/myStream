import * as React from "react";
import { cn } from "@/lib/utils";
import { useMaterial } from "@/material/provider";
import { useSound } from "@/sound/provider";

/** `default` is the theme's field height; `sm` is 2.25rem with `text-sm`, for dense forms and tables. */
export type InputSize = "default" | "sm";

export type InputTextProps = Omit<React.ComponentProps<"input">, "size"> & {
	/**
	 * Opt-in height: `default` (`h-input-height`) or `sm`. A number is still the native `size`
	 * attribute, the width in characters.
	 */
	size?: InputSize | number;
};

const FIELD =
	"flex h-input-height w-full rounded-md border border-input bg-transparent px-3 py-1 text-base shadow-sm transition-colors file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 md:text-sm";

const FIELD_SM =
	"flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm transition-colors file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50";

const InputText = React.forwardRef<HTMLInputElement, InputTextProps>(
	({ className, type, onFocus, size, ...props }, ref) => {
		const { play } = useSound("focus");
		const mat = useMaterial("input");

		return (
			<input
				onFocus={(e) => {
					play();
					onFocus?.(e);
				}}
				type={type}
				size={typeof size === "number" ? size : undefined}
				className={cn(
					size === "sm" ? FIELD_SM : FIELD,
					mat.enabled && "material-input",
					className,
				)}
				ref={ref}
				{...props}
			/>
		);
	},
);
InputText.displayName = "InputText";

export { InputText };
