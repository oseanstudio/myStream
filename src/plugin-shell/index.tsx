"use client";

import { ease } from "@unom/style";
import { cn } from "@unom/ui/lib/utils";
import Section from "@unom/ui/section";
import { Toaster } from "@unom/ui/toast";
import type { LucideIcon } from "lucide-react";
import { motion, stagger } from "motion/react";
import type { FC, ReactNode } from "react";

export type PluginShellNavItem = {
	id: string;
	label: string;
	icon?: LucideIcon;
};

export type PluginShellProps = {
	/** Tab strip entries, in render order. */
	nav: ReadonlyArray<PluginShellNavItem>;
	/** `id` of the active nav entry. */
	active: string;
	onNavigate: (id: string) => void;
	children: ReactNode;
	/** Mount @unom/ui's `<Toaster position="top-right">`. Default true. */
	toaster?: boolean;
	/**
	 * Optional chrome above the tab strip. The shell renders whatever it's
	 * handed — the caller decides (via its own embedded-vs-standalone check)
	 * whether a header belongs there at all.
	 */
	standaloneHeader?: ReactNode;
	/** Tailwind max-width utility for the centered column. */
	maxWidth?: string;
};

const NAV_CONTAINER = { from: {}, enter: {} };
const NAV_ITEM = {
	from: { opacity: 0, x: -20 },
	enter: { opacity: 1, x: 0 },
};

/**
 * The in-iframe app frame for plugin UIs: a horizontal pill tab strip (console
 * entry stagger, brand hover-wash) over a Section-wrapped content column, plus
 * an optional toaster. Purely presentational — routing stays with the caller.
 */
export const PluginShell: FC<PluginShellProps> = ({
	nav,
	active,
	onNavigate,
	children,
	toaster = true,
	standaloneHeader,
	maxWidth = "max-w-5xl",
}) => (
	<div className="flex min-h-svh w-full flex-col text-main">
		{standaloneHeader}
		<div className={cn("mx-auto w-full px-4", maxWidth)}>
			<motion.nav
				aria-label="Plugin sections"
				initial="from"
				animate="enter"
				variants={NAV_CONTAINER}
				transition={{ delayChildren: stagger(0.06) }}
				className="flex flex-row flex-nowrap items-center gap-1 overflow-x-auto py-3 [scrollbar-width:none]"
			>
				{nav.map(({ id, label, icon: Icon }) => {
					const isActive = id === active;
					return (
						<motion.button
							key={id}
							type="button"
							variants={NAV_ITEM}
							transition={ease.quint(0.8).out}
							whileHover={{ scale: 1.02 }}
							whileTap={{ scale: 0.98 }}
							onClick={() => onNavigate(id)}
							aria-current={isActive ? "page" : undefined}
							className={cn(
								"group relative inline-flex shrink-0 cursor-pointer items-center gap-2 overflow-hidden whitespace-nowrap rounded-button px-4 py-2 text-sm transition-colors",
								isActive
									? "bg-brand/15 font-medium text-main"
									: "text-main/60 hover:text-main",
							)}
						>
							{/* Hover brightens: a brand-tinted wash layered OVER whatever the
							    pill's background is (transparent or the active tint), so the
							    item gets lighter on hover — including the active one. */}
							<span
								aria-hidden="true"
								className="pointer-events-none absolute inset-0 bg-brand/0 transition-colors duration-200 group-hover:bg-brand/15"
							/>
							{Icon && <Icon className="relative size-4" aria-hidden="true" />}
							<span className="relative">{label}</span>
						</motion.button>
					);
				})}
			</motion.nav>
		</div>
		<div className={cn("mx-auto w-full px-4", maxWidth)}>
			{/* Keyed by the active tab so each view replays the console entry
			    stagger — the children swap wholesale on navigation anyway. */}
			<Section key={active} maxWidth={false}>
				{children}
			</Section>
		</div>
		{toaster && <Toaster position="top-right" />}
	</div>
);
