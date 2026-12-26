"use client";

import { cn } from "@unom/ui/lib/utils";
import { MoreHorizontal, X } from "lucide-react";
import {
	AnimatePresence,
	MotionConfig,
	motion,
	stagger,
	type Variants,
} from "motion/react";
import { Dialog as D } from "radix-ui";
import {
	type ComponentType,
	type FC,
	Fragment,
	type ReactNode,
	useEffect,
	useId,
	useState,
} from "react";
import { Button } from "../button";
import { capped, FADE, ROW, staggerProps } from "../stagger";

/** One destination. The app says which one is `active`; the shell never reads a router. */
export type NavEntry = {
	id: string;
	label: string;
	/** One line for the phone's More list: what the page is for. */
	hint?: string;
	icon: ComponentType<{ className?: string }>;
	active: boolean;
	/** A count or a mark beside the label, e.g. open items. */
	badge?: ReactNode;
	/** One of the phone bar's four; the rest open from More. */
	phone?: boolean;
};

export type NavGroup = {
	id: string;
	/** The group's heading; the first group usually has none. */
	label?: string;
	entries: NavEntry[];
};

/** What the shell hands `renderLink`: put all of it on the router's link. */
export type NavLinkProps = {
	className: string;
	children: ReactNode;
	"aria-current"?: "page";
};

export type AppShellLabels = {
	/** Names the navigation landmark, e.g. "Main". */
	navigation: string;
	/** The phone bar's last tab, and the title of the list it opens. */
	more: string;
	/** Closes that list. */
	close: string;
	/** The skip link, e.g. "Skip to content". */
	skip: string;
};

type MaxWidth = "5xl" | "7xl" | "none";
const MAX: Record<MaxWidth, string | undefined> = {
	"5xl": "max-w-5xl",
	"7xl": "max-w-7xl",
	none: undefined,
};

// Centred in the collapsed rail, where the label is hidden; left-aligned beside it from lg.
const ITEM =
	"group relative flex items-center justify-center gap-3 rounded-md px-3 py-2 text-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:justify-start";
const ACTIVE = "bg-primary/15 font-medium text-foreground";
const RISE = { from: { opacity: 0, x: -20 }, enter: { opacity: 1, x: 0 } };

/** The phone bar slides up on load and its tabs rise in turn behind it, as the sidebar's items do. */
const BAR: Variants = {
	from: { y: "100%" },
	enter: {
		y: 0,
		transition: {
			type: "spring",
			bounce: 0,
			duration: 0.45,
			delayChildren: stagger(0.05, { startDelay: 0.1 }),
		},
	},
};
const TAB_RISE = { from: { opacity: 0, y: 12 }, enter: { opacity: 1, y: 0 } };

/** The More sheet rises over the bar with its rows following; `exit` plays it back out. */
const SHEET: Variants = {
	from: { opacity: 0, y: 24 },
	enter: {
		opacity: 1,
		y: 0,
		transition: {
			type: "spring",
			bounce: 0,
			duration: 0.35,
			delayChildren: (i: number) => 0.05 + capped(0.03)(i),
		},
	},
	exit: { opacity: 0, y: 16, transition: { duration: 0.15 } },
};

/** A press answers at once. Objects, never labels: a label would stop the item inheriting. */
const PRESS = { scale: 0.9 };
const ROW_PRESS = { scale: 0.98 };

const TAB =
	"flex min-w-0 flex-1 flex-col items-center justify-center gap-1 px-0.5 py-2 text-muted-foreground transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring";
const TAB_ON = "font-medium text-foreground";
const TAB_LABEL = "w-full truncate text-center text-xs leading-tight";
const MORE_ROW =
	"flex min-h-11 items-center gap-3 px-4 py-2.5 text-sm text-muted-foreground transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring";

const SKIP =
	"sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-110 focus:rounded-md focus:bg-primary focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-primary-foreground focus:outline-none";

export type AppShellProps = {
	nav: readonly NavGroup[];
	/** The app's link for an entry: `(entry, props) => <Link to={paths[entry.id]} {...props} />`. */
	renderLink: (entry: NavEntry, props: NavLinkProps) => ReactNode;
	/**
	 * The top of the sidebar, and the phone's top bar. Between `sm` and `lg` the sidebar is 4rem
	 * wide: hide a wordmark there with `sm:max-lg:hidden`.
	 */
	brand: ReactNode;
	/** The bottom of the sidebar (the user chip), and of the phone's More list. Same rule. */
	footer?: ReactNode;
	/** A top bar over the page, e.g. search. On a phone it sits beside the brand. */
	header?: ReactNode;
	/** The page. */
	children: ReactNode;
	labels: AppShellLabels;
	/** The content column's cap. */
	maxWidth?: MaxWidth;
};

/**
 * The signed-in frame: a sidebar from `sm` (icons only until `lg`), and on a phone a bottom bar
 * of up to four pages plus More. It sets `--app-bottom-inset` to the bar's height, so a block
 * that sticks to the bottom (a table's bulk bar) clears it.
 */
export const AppShell: FC<AppShellProps> = ({
	nav,
	renderLink,
	brand,
	footer,
	header,
	children,
	labels,
	maxWidth = "5xl",
}) => {
	const mainId = useId();
	return (
		<div className="flex min-h-dvh [--app-bottom-inset:calc(4rem+env(safe-area-inset-bottom))] sm:[--app-bottom-inset:0px]">
			<a href={`#${mainId}`} className={SKIP}>
				{labels.skip}
			</a>
			{/* Sticky at viewport height: the page scrolls, the sidebar stays; its own overflow lets
			    the nav scroll on a short viewport. */}
			<aside className="sticky top-0 hidden h-dvh w-16 shrink-0 flex-col overflow-y-auto border-r bg-card/40 p-2 sm:flex lg:w-60 lg:p-4">
				<div className="mb-7 flex min-h-9 items-center justify-center px-2 pt-1 lg:justify-start">
					{brand}
				</div>
				<MotionConfig reducedMotion="user">
					<motion.nav
						initial="from"
						animate="enter"
						{...staggerProps()}
						aria-label={labels.navigation}
						className="flex flex-col gap-1"
					>
						{nav.map((group, g) => (
							<Fragment key={group.id}>
								{group.label ? (
									// Invisible at icon width, where a divider does the same job in 1 px.
									<motion.p
										variants={FADE}
										className="mt-6 border-t px-3 pt-4 pb-1 text-xs font-medium text-muted-foreground lg:border-0 lg:pt-0"
									>
										<span className="hidden lg:inline">{group.label}</span>
									</motion.p>
								) : (
									g > 0 && (
										<motion.div
											variants={FADE}
											className="mt-4 border-t pt-3"
										/>
									)
								)}
								<ul aria-label={group.label} className="flex flex-col gap-1">
									{group.entries.map((entry) => (
										<SidebarLink
											key={entry.id}
											entry={entry}
											renderLink={renderLink}
										/>
									))}
								</ul>
							</Fragment>
						))}
					</motion.nav>
				</MotionConfig>
				{footer && <div className="mt-auto pt-6">{footer}</div>}
			</aside>

			{/* `min-w-0`, not `overflow-x-hidden`: that would make this the scroll container and
			    a sticky table header would stop sticking to the page. */}
			<div className="flex min-w-0 flex-1 flex-col">
				<header className={cn("border-b bg-card/40", !header && "sm:hidden")}>
					<div
						className={cn(
							"mx-auto flex w-full items-center gap-3 px-4 py-3 sm:px-10",
							MAX[maxWidth],
						)}
					>
						<div className="flex shrink-0 items-center sm:hidden">{brand}</div>
						{header && (
							<div className="flex min-w-0 flex-1 items-center justify-end gap-2 sm:justify-start">
								{header}
							</div>
						)}
					</div>
				</header>
				<main id={mainId} tabIndex={-1} className="flex-1 outline-none">
					{/* A 16 px gutter on a phone, and room for the fixed bottom bar under the page. */}
					<div
						className={cn(
							"mx-auto w-full px-4 py-6 pb-24 sm:p-10",
							MAX[maxWidth],
						)}
					>
						{children}
					</div>
				</main>
			</div>

			<PhoneNav
				nav={nav}
				renderLink={renderLink}
				footer={footer}
				labels={labels}
			/>
		</div>
	);
};

function SidebarLink({
	entry,
	renderLink,
}: {
	entry: NavEntry;
	renderLink: AppShellProps["renderLink"];
}) {
	const Icon = entry.icon;
	return (
		<motion.li
			variants={RISE}
			whileHover={{ scale: 1.02 }}
			whileTap={{ scale: 0.98 }}
			// motion makes a pressable element a tab stop; the link inside is the one.
			tabIndex={-1}
			// The rail's tooltip, where the label is not drawn.
			title={entry.label}
		>
			{renderLink(entry, {
				className: cn(ITEM, entry.active && ACTIVE),
				...(entry.active ? { "aria-current": "page" as const } : {}),
				children: (
					<>
						{/* Hover brightens: a wash layered over whatever the link's background is, so
						    the active item gets lighter too. */}
						<span
							aria-hidden
							className="pointer-events-none absolute inset-0 rounded-md bg-primary/0 transition-colors duration-200 group-hover:bg-primary/15"
						/>
						<span aria-hidden className="relative flex shrink-0">
							<Icon className="size-4" />
						</span>
						<span className="relative hidden min-w-0 flex-1 truncate lg:block">
							{entry.label}
						</span>
						{/* The link's name at icon width. */}
						<span className="sr-only lg:hidden">{entry.label}</span>
						{entry.badge != null && (
							<>
								<span className="relative hidden shrink-0 lg:flex">
									{entry.badge}
								</span>
								<span className="sr-only lg:hidden">{entry.badge}</span>
								<span
									aria-hidden
									className="absolute top-1.5 right-2.5 size-2 rounded-full bg-primary lg:hidden"
								/>
							</>
						)}
					</>
				),
			})}
		</motion.li>
	);
}

/**
 * The phone's navigation (below `sm`): up to four pages, plus More. More opens a list (icon,
 * label, one line of what the page is for) of every page the bar has no room for, then the
 * footer. A pill behind the icon marks the page.
 */
function PhoneNav({
	nav,
	renderLink,
	footer,
	labels,
}: Pick<AppShellProps, "nav" | "renderLink" | "footer" | "labels">) {
	const [open, setOpen] = useState(false);
	const pill = useId();
	const all = nav.flatMap((g) => g.entries);
	// No entry asks for the bar: the first four take it.
	const wanted = all.some((e) => e.phone) ? all.filter((e) => e.phone) : all;
	const bar = wanted.slice(0, 4);
	const rest = nav
		.map((g) => ({ ...g, entries: g.entries.filter((e) => !bar.includes(e)) }))
		.filter((g) => g.entries.length > 0);
	const more = rest.length > 0 || !!footer;
	const restActive = rest.some((g) => g.entries.some((e) => e.active));

	// A sheet left open while the window grows past the phone layout would hold focus unseen.
	useEffect(() => {
		if (!open) return;
		const wide = window.matchMedia("(min-width: 40rem)");
		const close = () => {
			if (wide.matches) setOpen(false);
		};
		wide.addEventListener("change", close);
		return () => wide.removeEventListener("change", close);
	}, [open]);

	return (
		<MotionConfig reducedMotion="user">
			<motion.nav
				initial="from"
				animate="enter"
				variants={BAR}
				aria-label={labels.navigation}
				className="fixed inset-x-0 bottom-0 z-50 border-t bg-card/95 backdrop-blur sm:hidden"
				style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
			>
				<div className="flex">
					{bar.map((entry) => {
						const Icon = entry.icon;
						return (
							<motion.div
								key={entry.id}
								variants={TAB_RISE}
								whileTap={PRESS}
								tabIndex={-1}
								className="flex min-w-0 flex-1"
							>
								{renderLink(entry, {
									className: cn(TAB, entry.active && TAB_ON),
									...(entry.active ? { "aria-current": "page" as const } : {}),
									children: (
										<>
											<TabIcon
												active={entry.active}
												pill={pill}
												dot={entry.badge != null}
											>
												<Icon className="size-5 shrink-0" />
											</TabIcon>
											<span className={TAB_LABEL}>{entry.label}</span>
											{entry.badge != null && (
												<span className="sr-only">{entry.badge}</span>
											)}
										</>
									),
								})}
							</motion.div>
						);
					})}
					{more && (
						<motion.button
							type="button"
							variants={TAB_RISE}
							whileTap={PRESS}
							onClick={() => setOpen(true)}
							aria-haspopup="dialog"
							aria-expanded={open}
							className={cn(TAB, (open || restActive) && TAB_ON)}
						>
							<TabIcon active={restActive} pill={pill}>
								<MoreHorizontal className="size-5 shrink-0" />
							</TabIcon>
							<span className={TAB_LABEL}>{labels.more}</span>
						</motion.button>
					)}
				</div>
			</motion.nav>

			<D.Root open={open} onOpenChange={setOpen}>
				<AnimatePresence>
					{open && (
						<D.Portal forceMount>
							<MotionConfig reducedMotion="user">
								<D.Overlay asChild forceMount>
									<motion.div
										className="fixed inset-0 z-100 bg-black/40 sm:hidden"
										initial={{ opacity: 0 }}
										animate={{ opacity: 1 }}
										exit={{ opacity: 0, transition: { duration: 0.15 } }}
									/>
								</D.Overlay>
								<D.Content asChild forceMount aria-describedby={undefined}>
									<motion.div
										initial="from"
										animate="enter"
										exit="exit"
										variants={SHEET}
										className="fixed inset-x-0 bottom-0 z-100 flex max-h-[80dvh] flex-col rounded-t-card border-t bg-card outline-none sm:hidden"
										style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
									>
										<div className="flex items-center justify-between gap-3 py-2 pr-2 pl-4">
											<D.Title className="text-sm font-semibold">
												{labels.more}
											</D.Title>
											<D.Close asChild>
												<Button
													variant="ghost"
													size="icon"
													aria-label={labels.close}
													title={labels.close}
												>
													<X className="size-4" aria-hidden />
												</Button>
											</D.Close>
										</div>
										{/* The list ends in a short fade and an inset, so a row or heading that scrolls
										    under the footer fades out instead of showing half, and the last row rests clear of it. */}
										{/* biome-ignore lint/a11y/noStaticElementInteractions: a tap on any link inside closes the list; the links are the controls. */}
										{/* biome-ignore lint/a11y/useKeyWithClickEvents: Enter on a link arrives here as its click. */}
										<div
											className="scroll-pb-6 overflow-y-auto pb-6 [-webkit-mask-image:linear-gradient(to_bottom,#000_calc(100%-1.5rem),transparent)] [mask-image:linear-gradient(to_bottom,#000_calc(100%-1.5rem),transparent)]"
											onClick={(e) => {
												if ((e.target as Element).closest("a")) setOpen(false);
											}}
										>
											{rest.map((group) => (
												<div key={group.id} className="border-b last:border-0">
													{group.label && (
														<motion.p
															variants={ROW}
															className="px-4 pt-3 pb-1 text-xs font-medium text-muted-foreground"
														>
															{group.label}
														</motion.p>
													)}
													<ul
														aria-label={group.label}
														className={group.label ? undefined : "pt-1"}
													>
														{group.entries.map((entry) => (
															<MoreRow
																key={entry.id}
																entry={entry}
																renderLink={renderLink}
															/>
														))}
													</ul>
												</div>
											))}
										</div>
										{footer && (
											<motion.div variants={ROW} className="border-t p-4">
												{footer}
											</motion.div>
										)}
									</motion.div>
								</D.Content>
							</MotionConfig>
						</D.Portal>
					)}
				</AnimatePresence>
			</D.Root>
		</MotionConfig>
	);
}

/**
 * A tab's icon, over the pill that marks the page you are on. The pill is one shared
 * `layoutId`, so switching tabs slides it across instead of blinking it out and back in.
 */
function TabIcon({
	active,
	pill,
	dot = false,
	children,
}: {
	active: boolean;
	pill: string;
	dot?: boolean;
	children: ReactNode;
}) {
	return (
		<span
			aria-hidden
			className="relative flex h-7 w-12 items-center justify-center"
		>
			{active && (
				<motion.span
					layoutId={pill}
					className="absolute inset-0 rounded-full bg-primary/15"
					transition={{ type: "spring", bounce: 0, duration: 0.4 }}
				/>
			)}
			<span className="relative flex">{children}</span>
			{dot && (
				<span className="absolute top-0.5 right-2.5 size-2 rounded-full bg-primary" />
			)}
		</span>
	);
}

/** A row of the More list: icon, label, and the one line that says what the page is for. */
function MoreRow({
	entry,
	renderLink,
}: {
	entry: NavEntry;
	renderLink: AppShellProps["renderLink"];
}) {
	const Icon = entry.icon;
	return (
		<motion.li variants={ROW} whileTap={ROW_PRESS} tabIndex={-1}>
			{renderLink(entry, {
				className: cn(
					MORE_ROW,
					entry.active && "bg-primary/15 text-foreground",
				),
				...(entry.active ? { "aria-current": "page" as const } : {}),
				children: (
					<>
						<span aria-hidden className="flex shrink-0">
							<Icon className="size-5" />
						</span>
						<span className="min-w-0 flex-1">
							<span className="block font-medium text-foreground">
								{entry.label}
							</span>
							{entry.hint && (
								<span className="block truncate text-xs">{entry.hint}</span>
							)}
						</span>
						{entry.badge != null && (
							<span className="flex shrink-0">{entry.badge}</span>
						)}
					</>
				),
			})}
		</motion.li>
	);
}

// The header's inset matches `main` plus the page Section's own, so the brand lines up with titles.
const FRAME_INSET =
	"px-[calc(1rem+var(--spacing-main))] sm:px-[calc(2.5rem+var(--spacing-main))]";

/**
 * The frame of an app without a sidebar: the banner, then the page in `main`. The header sits
 * outside `main`, so a screen reader finds both landmarks.
 */
export const AppFrame: FC<{
	/** The banner's content: the brand link first, then whatever the app adds. */
	header: ReactNode;
	/** Under the page, its edges in line with the header's, e.g. the legal links. */
	footer?: ReactNode;
	children: ReactNode;
	/** Renders a skip link with this text as the first focusable element. */
	skip?: string;
	maxWidth?: MaxWidth;
}> = ({ header, footer, children, skip, maxWidth = "5xl" }) => {
	const mainId = useId();
	return (
		<>
			{skip && (
				<a href={`#${mainId}`} className={SKIP}>
					{skip}
				</a>
			)}
			<header
				className={cn(
					"mx-auto flex w-full items-center justify-between gap-4 pt-6 sm:pt-10",
					MAX[maxWidth],
					FRAME_INSET,
				)}
			>
				{header}
			</header>
			<main
				id={mainId}
				tabIndex={-1}
				className={cn(
					"mx-auto w-full flex-1 px-4 py-6 outline-none sm:px-10 sm:pb-10",
					MAX[maxWidth],
				)}
			>
				{children}
			</main>
			{footer && (
				<footer
					className={cn("mx-auto w-full pb-6", MAX[maxWidth], FRAME_INSET)}
				>
					{footer}
				</footer>
			)}
		</>
	);
};
