"use client";

import { Label } from "@unom/ui/form/label";
import { cn } from "@unom/ui/lib/utils";
import type { FC, ReactNode } from "react";
import { Card } from "../card";

export type SettingsGroupProps = {
	title: string;
	description?: string;
	/** Trailing slot under the rows, bottom-right (e.g. a save button). */
	footer?: ReactNode;
	className?: string;
	children: ReactNode;
};

/**
 * A titled card of settings rows, on the house card. Compose with `SettingsRow` children; rows
 * are separated by hairline dividers. Colours come from the theme's tokens only.
 */
export const SettingsGroup: FC<SettingsGroupProps> = ({
	title,
	description,
	footer,
	className,
	children,
}) => (
	<Card className={className}>
		<div className="flex flex-col gap-1 px-padding-card pt-padding-card">
			<h4 className="font-semibold">{title}</h4>
			{description && (
				<p className="text-sm text-muted-foreground">{description}</p>
			)}
		</div>
		<div
			className={cn(
				"flex flex-col divide-y divide-border px-padding-card",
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
	</Card>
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

/**
 * One labelled setting: label and muted description left; from `sm` the control sits at the row's
 * end, as wide as its content, and below `sm` it stacks under the label. `vertical` stacks it
 * from `sm` up as well, for a control that wants the row's width.
 */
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
			vertical
				? "grid-cols-1"
				: "items-center sm:grid-cols-[minmax(0,1fr)_auto]",
			className,
		)}
	>
		<div className="flex flex-col gap-1">
			<Label htmlFor={htmlFor}>{label}</Label>
			{description && (
				<p className="text-sm text-muted-foreground">{description}</p>
			)}
		</div>
		<div
			className={cn("flex min-w-0 items-center", !vertical && "sm:justify-end")}
		>
			{children}
		</div>
	</div>
);
