import { cn } from "@unom/ui/lib/utils";
import { CircleAlert, CircleCheck, Info, TriangleAlert } from "lucide-react";
import type { FC, ReactNode } from "react";

export type CalloutTone = "info" | "success" | "warn" | "error";

const TONE = {
	info: {
		icon: Info,
		box: "border-primary/40 bg-primary/5",
		text: "text-primary",
	},
	success: {
		icon: CircleCheck,
		box: "border-success/40 bg-success/5",
		text: "text-success",
	},
	warn: {
		icon: TriangleAlert,
		box: "border-warning/40 bg-warning/5",
		text: "text-warning",
	},
	error: {
		icon: CircleAlert,
		box: "border-destructive/40 bg-destructive/5",
		text: "text-destructive",
	},
} as const;

/**
 * A notice inside the page: something the reader should know before they go on. `error` is
 * announced at once (`role="alert"`), the others politely (`role="status"`).
 */
export const Callout: FC<{
	tone?: CalloutTone;
	/** The notice in a few words, in the tone's colour. */
	title?: ReactNode;
	children?: ReactNode;
	/** The next move, e.g. a small button; drops under the text on a phone. */
	action?: ReactNode;
	className?: string;
}> = ({ tone = "info", title, children, action, className }) => {
	const { icon: Icon, box, text } = TONE[tone];
	return (
		<div
			role={tone === "error" ? "alert" : "status"}
			className={cn(
				"flex flex-wrap items-start gap-x-3 gap-y-2 rounded-lg border p-4 text-sm",
				box,
				className,
			)}
		>
			<Icon className={cn("mt-0.5 size-4 shrink-0", text)} aria-hidden />
			<div className="min-w-0 flex-1 basis-48 space-y-1">
				{title && <p className={cn("font-medium", text)}>{title}</p>}
				{children && <div>{children}</div>}
			</div>
			{action && (
				<div className="flex shrink-0 items-center gap-1 pl-7 sm:pl-0">
					{action}
				</div>
			)}
		</div>
	);
};
