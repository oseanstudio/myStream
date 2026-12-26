"use client";

// A dropdown of actions: Radix's dropdown menu in the house tokens, like the Select.
import { cn } from "@unom/ui/lib/utils";
import { Check, ChevronRight, MoreHorizontal } from "lucide-react";
import { DropdownMenu as M } from "radix-ui";
import { type ComponentProps, type FC, type ReactNode, useId } from "react";
import { Button } from "../button";

// `z-110`: one layer above the dialogs and the library select (`z-100`), so a menu opened
// inside a dialog paints over it. The Select's entrance: a fade and a 95% zoom from the trigger.
const CONTENT =
	"z-110 min-w-48 origin-(--radix-dropdown-menu-content-transform-origin) overflow-x-hidden overflow-y-auto rounded-md border bg-popover p-1 text-popover-foreground shadow-md data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95 data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2";
// 44 px to a finger, the compact line to a mouse.
const ITEM =
	"relative flex cursor-default select-none items-center gap-2 rounded-sm px-2 py-1.5 text-sm outline-none focus:bg-primary/15 data-[disabled]:pointer-events-none data-[disabled]:opacity-50 data-[state=open]:bg-primary/15 pointer-coarse:min-h-11 [&_svg]:size-4 [&_svg]:shrink-0";

// Never taller than the room beside the trigger: a long menu scrolls.
const FIT = "max-h-(--radix-dropdown-menu-content-available-height)";
const LINE = "-mx-1 my-1 h-px bg-border";

/** The menu's root. Not modal by default: the page behind stays scrollable and clickable. */
export const Menu = ({
	modal = false,
	...props
}: ComponentProps<typeof M.Root>) => <M.Root modal={modal} {...props} />;

/** What opens the menu; `asChild` hands the role to a Button of your own. */
/**
 * The control that opens the menu. An animated button answers Enter with a `pointerdown` of its
 * own. Taken for a click, it would close the menu the key just opened, and leave the first entry
 * without the focus.
 */
export const MenuTrigger = (props: ComponentProps<typeof M.Trigger>) => (
	<M.Trigger
		onPointerDown={(e) => {
			if (e.isTrusted) return;
			e.preventDefault();
			// Radix went over to the mouse with that event; any key takes it back to the keyboard.
			document.dispatchEvent(new KeyboardEvent("keydown"));
		}}
		{...props}
	/>
);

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
			className={cn(CONTENT, FIT, className)}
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
export const MenuSeparator = () => <M.Separator className={LINE} />;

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

/** Actions that belong together, under their name, with a line to what stands above and below. */
export const MenuGroup: FC<{ label: ReactNode; children: ReactNode }> = ({
	label,
	children,
}) => {
	const id = useId();
	return (
		<>
			<M.Separator className={cn(LINE, "first:hidden")} />
			<M.Group aria-labelledby={id}>
				<MenuLabel id={id}>{label}</MenuLabel>
				{children}
			</M.Group>
			<M.Separator className={cn(LINE, "last:hidden")} />
		</>
	);
};

/**
 * One of a few values, picked from a submenu whose entry names the current one. In a menu of
 * entries with icons, `icon` goes before the label, `tick="end"` keeps the options in line with
 * the entries around them, and `showValue={false}` leaves the current value to the submenu.
 */
export function MenuChoice<V extends string>({
	icon,
	label,
	value,
	options,
	onChange,
	disabled,
	tick = "start",
	showValue = true,
}: {
	icon?: ReactNode;
	label: string;
	value: V;
	options: readonly { value: V; label: string; disabled?: boolean }[];
	onChange: (value: V) => void;
	disabled?: boolean;
	/** The side of an option its tick stands on. */
	tick?: "start" | "end";
	/** Name the current value on the entry. */
	showValue?: boolean;
}) {
	const current = options.find((o) => o.value === value)?.label;
	return (
		<M.Sub>
			<M.SubTrigger className={ITEM} disabled={disabled}>
				{icon}
				{label}
				<span className="ms-auto ps-4 text-muted-foreground">
					{showValue && current}
				</span>
				<ChevronRight
					className="text-muted-foreground rtl:-scale-x-100"
					aria-hidden
				/>
			</M.SubTrigger>
			<M.Portal>
				<M.SubContent sideOffset={4} className={cn(CONTENT, FIT)}>
					<M.RadioGroup value={value} onValueChange={(v) => onChange(v as V)}>
						{options.map((o) => (
							<M.RadioItem
								key={o.value}
								value={o.value}
								disabled={o.disabled}
								className={cn(ITEM, tick === "end" ? "pe-8" : "ps-8")}
							>
								<M.ItemIndicator
									className={cn(
										"absolute flex items-center",
										tick === "end" ? "end-2" : "start-2",
									)}
								>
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
		className={cn(ITEM, "ps-8")}
	>
		<M.ItemIndicator className="absolute start-2 flex items-center">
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
}> = ({ label, id, disabled, children }) => {
	const own = useId();
	// The menu takes its name from the button, so both need the same id.
	const button = id ?? own;
	return (
		<Menu>
			<MenuTrigger asChild disabled={disabled}>
				<Button
					id={button}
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
			<MenuContent aria-labelledby={button}>{children}</MenuContent>
		</Menu>
	);
};
