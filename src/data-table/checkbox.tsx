"use client";

import { Checkbox as UnomCheckbox } from "@unom/ui/form/checkbox";
import { cn } from "@unom/ui/lib/utils";
import type { ComponentProps } from "react";

/**
 * @unom/ui's checkbox as the house draws it (an unchecked border in the quiet text, the tick in
 * `--primary-foreground`), a dash when some of a group are picked, and 44 px to a finger.
 */
export const Checkbox = ({
	className,
	...props
}: ComponentProps<typeof UnomCheckbox>) => (
	<UnomCheckbox
		className={cn(
			"border-muted-foreground/70 after:-inset-3.5 data-[state=checked]:text-primary-foreground",
			"data-[state=indeterminate]:border-primary data-[state=indeterminate]:bg-primary data-[state=indeterminate]:text-primary-foreground dark:data-[state=indeterminate]:bg-primary",
			"data-[state=indeterminate]:before:absolute data-[state=indeterminate]:before:h-0.5 data-[state=indeterminate]:before:w-2 data-[state=indeterminate]:before:rounded-full data-[state=indeterminate]:before:bg-current data-[state=indeterminate]:[&_svg]:hidden",
			className,
		)}
		{...props}
	/>
);
