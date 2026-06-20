import * as React from "react";
import { cn } from "@/lib/utils";
import { useMaterial } from "@/material/provider";
import { useSound } from "@/sound/provider";

const InputText = React.forwardRef<
	HTMLInputElement,
	React.ComponentProps<"input">
>(({ className, type, onFocus, ...props }, ref) => {
	const { play } = useSound("focus");
	const mat = useMaterial("input");

	return (
		<input
			onFocus={(e) => {
				play();
				onFocus?.(e);
			}}
			type={type}
			className={cn(
				"flex h-input-height w-full rounded-md border border-input bg-transparent px-3 py-1 text-base shadow-sm transition-colors file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 md:text-sm",
				mat.enabled && "material-input",
				className,
			)}
			ref={ref}
			{...props}
		/>
	);
});
InputText.displayName = "InputText";

export { InputText };
