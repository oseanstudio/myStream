"use client";

import { AnimatedCard } from "@unom/ui/card";
import { Label } from "@unom/ui/form/label";
import { cn } from "@unom/ui/lib/utils";
import Text from "@unom/ui/text";
import type { FC, ReactNode } from "react";

export type SettingsGroupProps = {
	title: string;
	description?: string;
	/** Trailing slot under the rows, bottom-right (e.g. a save button). */
	footer?: ReactNode;
	className?: string;
	children: ReactNode;
};

/**
 * A titled card of settings rows. Compose with `SettingsRow` children;
 * rows are separated by hairline dividers.
 */
export const SettingsGroup: FC<SettingsGroupProps> = ({
	title,
	description,
	footer,
	className,
	children,
}) => (
	<AnimatedCard padding={false} className={className}>
		<div className="flex flex-col gap-1 px-padding-card pt-padding-card">
			<Text tag="h4" className="font-semibold">
				{title}
			</Text>
			{description && <p className="text-main/60 text-sm">{description}</p>}
		</div>
		<div
			className={cn(
				"flex flex-col divide-y divide-accent/20 px-padding-card",
				!footer && "pb-2",
			)}
		>
			{children}
		</div>
		{footer && (
			<div className="flex justify-end px-padding-card pb-padding-card">
				{footer}
			</div>
		)}
	</AnimatedCard>
);

export type SettingsRowProps = {
	label: string;
	description?: string;
	/** Forwarded to the label so clicking it focuses the control. */
	htmlFor?: string;
	/** Stack the control under the label instead of right-aligning it. */
	vertical?: boolean;
	className?: string;
	children: ReactNode;
};

/** One labelled setting: label + muted description left, control right. */
export const SettingsRow: FC<SettingsRowProps> = ({
	label,
	description,
	htmlFor,
	vertical = false,
	className,
	children,
}) => (
	<div
		className={cn(
			"grid gap-2 py-4",
			vertical ? "grid-cols-1" : "items-center sm:grid-cols-[1fr_auto]",
			className,
		)}
	>
		<div className="flex flex-col gap-1">
			<Label htmlFor={htmlFor}>{label}</Label>
			{description && <p className="text-main/60 text-sm">{description}</p>}
		</div>
		<div
			className={cn("flex min-w-0 items-center", !vertical && "sm:justify-end")}
		>
			{children}
		</div>
	</div>
);
