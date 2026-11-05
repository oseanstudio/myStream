import { type BadgeProps, Badge as UnomBadge } from "@unom/ui/badge";

/** @unom/ui's tinted badge; its default tone is `primary`, which lightens in dark mode. */
export const Badge = ({ variant, ...props }: BadgeProps) => (
	<UnomBadge
		variant={(variant ?? "default") === "default" ? "primary" : variant}
		{...props}
	/>
);

export type { BadgeProps };
