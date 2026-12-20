"use client";

// A dropdown of actions: Radix's dropdown menu in the house tokens, like the Select.
import { cn } from "@unom/ui/lib/utils";
import { Check, ChevronRight, MoreHorizontal } from "lucide-react";
import { DropdownMenu as M } from "radix-ui";
import type { ComponentProps, FC, ReactNode } from "react";
import { Button } from "../button";

// `z-110`: one layer above the dialogs and the library select (`z-100`), so a menu opened
// inside a dialog paints over it. The Select's entrance: a fade and a 95% zoom from the trigger.
const CONTENT =
	"z-110 min-w-48 origin-(--radix-dropdown-menu-content-transform-origin) overflow-x-hidden overflow-y-auto rounded-md border bg-popover p-1 text-popover-foreground shadow-md data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95 data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2";
// 44 px to a finger, the compact line to a mouse.
const ITEM =
	"relative flex cursor-default select-none items-center gap-2 rounded-sm px-2 py-1.5 text-sm outline-none focus:bg-primary/15 data-[disabled]:pointer-events-none data-[disabled]:opacity-50 data-[state=open]:bg-primary/15 pointer-coarse:min-h-11 [&_svg]:size-4 [&_svg]:shrink-0";

/** The menu's root. Not modal by default: the page behind stays scrollable and clickable. */
export const Menu = ({
	modal = false,
	...props
}: ComponentProps<typeof M.Root>) => <M.Root modal={modal} {...props} />;

/** What opens the menu; `asChild` hands the role to a Button of your own. */
export const MenuTrigger = M.Trigger;

/** The menu's surface in its portal, aligned to the trigger's end, above any dialog. */
export const MenuContent = ({
	className,
	align = "end",
	sideOffset = 4,
	...props
}: ComponentProps<typeof M.Content>) => (
	<M.Portal>
		<M.Content
			align={align}
			sideOffset={sideOffset}
			className={cn(
				CONTENT,
				"max-h-(--radix-dropdown-menu-content-available-height)",
				className,
			)}
			{...props}
		/>
	</M.Portal>
);

/** One action. `destructive` paints it red: anything that destroys, removes or interrupts. */
export const MenuItem = ({
	className,
	destructive,
	...props
}: ComponentProps<typeof M.Item> & { destructive?: boolean }) => (
	<M.Item
		className={cn(ITEM, destructive && "text-destructive", className)}
		{...props}
	/>
);

/** A line between groups of actions. */
export const MenuSeparator = () => (
	<M.Separator className="-mx-1 my-1 h-px bg-border" />
);

/** A group's name, above its items. */
export const MenuLabel = ({
	className,
	...props
}: ComponentProps<typeof M.Label>) => (
	<M.Label
		className={cn(
			"px-2 py-1.5 text-xs font-medium text-muted-foreground",
			className,
		)}
		{...props}
	/>
);

/** One of a few values, picked from a submenu that names the current one. */
export function MenuChoice<V extends string>({
	label,
	value,
	options,
	onChange,
	disabled,
}: {
	label: string;
	value: V;
	options: readonly { value: V; label: string; disabled?: boolean }[];
	onChange: (value: V) => void;
	disabled?: boolean;
}) {
	const current = options.find((o) => o.value === value)?.label;
	return (
		<M.Sub>
			<M.SubTrigger className={ITEM} disabled={disabled}>
				{label}
				<span className="ml-auto pl-4 text-muted-foreground">{current}</span>
				<ChevronRight className="text-muted-foreground" aria-hidden />
			</M.SubTrigger>
			<M.Portal>
				<M.SubContent sideOffset={4} className={CONTENT}>
					<M.RadioGroup value={value} onValueChange={(v) => onChange(v as V)}>
						{options.map((o) => (
							<M.RadioItem
								key={o.value}
								value={o.value}
								disabled={o.disabled}
								className={cn(ITEM, "pl-8")}
							>
								<M.ItemIndicator className="absolute left-2 flex items-center">
									<Check aria-hidden />
								</M.ItemIndicator>
								{o.label}
							</M.RadioItem>
						))}
					</M.RadioGroup>
				</M.SubContent>
			</M.Portal>
		</M.Sub>
	);
}

/** An on/off setting kept in the menu: ticked while on. The menu stays open on a tap. */
export const MenuCheck: FC<{
	checked: boolean;
	onChange: (checked: boolean) => void;
	disabled?: boolean;
	children: ReactNode;
}> = ({ checked, onChange, disabled, children }) => (
	<M.CheckboxItem
		checked={checked}
		disabled={disabled}
		onCheckedChange={(v) => onChange(v === true)}
		onSelect={(e) => e.preventDefault()}
		className={cn(ITEM, "pl-8")}
	>
		<M.ItemIndicator className="absolute left-2 flex items-center">
			<Check aria-hidden />
		</M.ItemIndicator>
		{children}
	</M.CheckboxItem>
);

/**
 * A row's further actions behind ⋯. `label` names the button for a screen reader and as its
 * tooltip; `id` is the button's, for handing focus back to it.
 */
export const RowMenu: FC<{
	label: string;
	id?: string;
	disabled?: boolean;
	children: ReactNode;
}> = ({ label, id, disabled, children }) => (
	<Menu>
		<MenuTrigger asChild disabled={disabled}>
			<Button
				id={id}
				variant="ghost"
				size="icon"
				// 44 px to the finger without a taller row.
				className="relative before:absolute before:-inset-1"
				aria-label={label}
				title={label}
			>
				<MoreHorizontal className="size-4" aria-hidden />
			</Button>
		</MenuTrigger>
		<MenuContent>{children}</MenuContent>
	</Menu>
);
