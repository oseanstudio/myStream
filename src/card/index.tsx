import { AnimatedCard } from "@unom/ui/card";
import type { ComponentProps } from "react";

/** @unom/ui's animated card with the soft ring; its parts own the inset, so the card has none. */
export const Card = ({
	padding = false,
	ring = "soft",
	...props
}: ComponentProps<typeof AnimatedCard>) => (
	<AnimatedCard padding={padding} ring={ring} {...props} />
);

export {
	CardContent,
	CardDescription,
	CardFooter,
	CardHeader,
	CardTitle,
} from "@unom/ui/card";
