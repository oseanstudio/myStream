import { AnimatedButton, buttonVariants } from "@unom/ui/button";
import type { ComponentProps } from "react";

export type ButtonProps = ComponentProps<typeof AnimatedButton>;

/** @unom/ui's animated button with the house hover wash on `outline` and `ghost`. */
export const Button = (props: ButtonProps) => (
	<AnimatedButton wash {...props} />
);

export { buttonVariants };
