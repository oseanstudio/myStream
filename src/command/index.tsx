"use client";

// The console's command palette, as data. Needs the optional peer `cmdk`.
import { cn } from "@unom/ui/lib/utils";
import { Spinner } from "@unom/ui/spinner";
import { Command as C, defaultFilter } from "cmdk";
import { Search } from "lucide-react";
import {
	type ComponentType,
	type FC,
	type ReactNode,
	useEffect,
	useRef,
	useState,
} from "react";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogTitle,
} from "../dialog";
import { useDebounced } from "../filter-bar";

export type CommandItemData = {
	id: string;
	label: string;
	/** Beside the label; a lucide icon works as is. */
	icon?: ComponentType<{ className?: string }>;
	/** More words that find it: a synonym, a path, an id. The label always counts. */
	keywords?: readonly string[];
	/** Right-aligned, e.g. "G then I". */
	shortcut?: string;
	disabled?: boolean;
	/** Runs after the palette has closed. */
	onSelect: () => void;
};

export type CommandGroupData = {
	id: string;
	/** The group's heading. */
	label?: string;
	items: readonly CommandItemData[];
};

export type CommandLabels = {
	/** The dialog's title for a screen reader, e.g. "Search". */
	title: string;
	/** Its description for a screen reader, e.g. "Jump to a page or an action". */
	description: string;
	placeholder: string;
	/** When nothing matches. */
	empty: string;
	/** While `onSearch` is on its way. */
	loading: string;
	/** When `onSearch` failed, e.g. "Couldn't search the library". */
	error: string;
};

/** Asks cmdk to show a row whatever was typed: the server matched it already. */
const REMOTE = "remote:";

/** Match on what a row says, never on its id: `device-4f` would match "dev". */
const byKeywords = (value: string, search: string, keywords?: string[]) =>
	value.startsWith(REMOTE)
		? 1
		: defaultFilter(keywords?.join(" ") ?? "", search);

const ITEM =
	"relative flex min-h-9 cursor-default select-none items-center gap-2 rounded-sm px-2 py-2 text-sm outline-none data-[disabled=true]:pointer-events-none data-[disabled=true]:opacity-50 data-[selected=true]:bg-primary/15 data-[selected=true]:text-foreground pointer-coarse:min-h-11 [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-muted-foreground";
const HEADING =
	"[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-muted-foreground";

const Row: FC<{
	item: CommandItemData;
	remote?: boolean;
	query: string;
	run: (item: CommandItemData) => void;
}> = ({ item, remote, query, run }) => {
	const Icon = item.icon;
	return (
		<C.Item
			value={`${remote ? REMOTE : "local:"}${item.id}`}
			keywords={[
				item.label,
				...(item.keywords ?? []),
				...(remote ? [query] : []),
			]}
			disabled={item.disabled}
			onSelect={() => run(item)}
			className={ITEM}
		>
			{Icon && <Icon aria-hidden />}
			<span className="min-w-0 flex-1 truncate">{item.label}</span>
			{item.shortcut && (
				<span className="ml-auto pl-2 text-xs text-muted-foreground">
					{item.shortcut}
				</span>
			)}
		</C.Item>
	);
};

/**
 * A search dialog over a list of actions: type to narrow, arrows to move, Enter to run. `groups`
 * are fixed and filtered here; `onSearch` adds groups that a server finds, asked after a pause
 * in typing once `minQuery` characters are in, the latest answer winning. Escape closes it.
 */
export const CommandPalette: FC<{
	open: boolean;
	onOpenChange: (open: boolean) => void;
	groups: readonly CommandGroupData[];
	/** Groups found for `query`, shown under the fixed ones. `signal` aborts a replaced request. */
	onSearch?: (
		query: string,
		signal: AbortSignal,
	) => Promise<readonly CommandGroupData[]>;
	/** Characters typed before `onSearch` is asked. */
	minQuery?: number;
	debounceMs?: number;
	labels: CommandLabels;
	/** Under the list: a hint about the keys. */
	footer?: ReactNode;
}> = ({
	open,
	onOpenChange,
	groups,
	onSearch,
	minQuery = 2,
	debounceMs = 200,
	labels,
	footer,
}) => {
	const [search, setSearch] = useState("");
	const q = search.trim();
	const settled = useDebounced(q, debounceMs);
	const latest = useRef(onSearch);
	latest.current = onSearch;
	const live = !!onSearch && open && settled.length >= minQuery;
	const [found, setFound] = useState<readonly CommandGroupData[]>([]);
	const [state, setState] = useState<"ready" | "loading" | "error">("ready");

	// The text and the answers are for one opening.
	useEffect(() => {
		if (open) return;
		setSearch("");
		setFound([]);
		setState("ready");
	}, [open]);
	useEffect(() => {
		if (!live) {
			setFound([]);
			setState("ready");
			return;
		}
		const ctrl = new AbortController();
		setState("loading");
		(async () => latest.current?.(settled, ctrl.signal) ?? [])().then(
			(next) => {
				if (ctrl.signal.aborted) return;
				setFound(next);
				setState("ready");
			},
			() => {
				if (!ctrl.signal.aborted) setState("error");
			},
		);
		return () => ctrl.abort();
	}, [live, settled]);

	const waiting =
		!!onSearch &&
		q.length >= minQuery &&
		(q !== settled || state === "loading");
	const run = (item: CommandItemData) => {
		onOpenChange(false);
		item.onSelect();
	};

	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent
				showCloseButton={false}
				// Near the top, so narrowing the list does not move the input.
				className="top-[12vh] max-w-xl translate-y-0 gap-0 overflow-hidden p-0 data-[state=closed]:zoom-out-100 data-[state=open]:zoom-in-100"
			>
				<div className="sr-only">
					<DialogTitle>{labels.title}</DialogTitle>
					<DialogDescription>{labels.description}</DialogDescription>
				</div>
				<C filter={byKeywords} className="flex w-full flex-col overflow-hidden">
					<div className="flex h-12 items-center gap-2 border-b px-3">
						<Search
							className="size-5 shrink-0 text-muted-foreground"
							aria-hidden
						/>
						<C.Input
							value={search}
							onValueChange={setSearch}
							placeholder={labels.placeholder}
							aria-label={labels.title}
							className="h-12 w-full bg-transparent text-base outline-none placeholder:text-muted-foreground md:text-sm"
						/>
					</div>
					<C.List className="max-h-[min(24rem,60dvh)] scroll-py-1 overflow-y-auto overflow-x-hidden p-1">
						{!waiting && state !== "error" && (
							<C.Empty className="px-2 py-6 text-center text-sm text-muted-foreground">
								{labels.empty}
							</C.Empty>
						)}
						{groups.map((g) => (
							<C.Group
								key={g.id}
								heading={g.label}
								className={cn("overflow-hidden", HEADING)}
							>
								{g.items.map((item) => (
									<Row key={item.id} item={item} query={q} run={run} />
								))}
							</C.Group>
						))}
						{found.map((g) => (
							<C.Group
								key={`remote:${g.id}`}
								heading={g.label}
								className={cn("overflow-hidden", HEADING)}
							>
								{g.items.map((item) => (
									<Row key={item.id} item={item} remote query={q} run={run} />
								))}
							</C.Group>
						))}
						{waiting && (
							<C.Loading label={labels.loading}>
								<div
									role="status"
									className="flex items-center gap-2 px-2 py-3 text-sm text-muted-foreground"
								>
									<Spinner
										className="size-4"
										aria-hidden
										label={labels.loading}
									/>
									{labels.loading}
								</div>
							</C.Loading>
						)}
						{state === "error" && (
							<p role="status" className="px-2 py-3 text-sm text-destructive">
								{labels.error}
							</p>
						)}
					</C.List>
					{footer && (
						<div className="border-t px-3 py-2 text-xs text-muted-foreground">
							{footer}
						</div>
					)}
				</C>
			</DialogContent>
		</Dialog>
	);
};

/**
 * Calls `onTrigger` on ⌘K and on Ctrl+K, and stops the browser's own use of the chord. Toggle
 * the palette from it: `useCommandShortcut(() => setOpen((o) => !o))`.
 */
export function useCommandShortcut(onTrigger: () => void, key = "k") {
	const latest = useRef(onTrigger);
	latest.current = onTrigger;
	useEffect(() => {
		const onKey = (e: KeyboardEvent) => {
			if (e.key.toLowerCase() !== key || !(e.metaKey || e.ctrlKey)) return;
			if (e.altKey || e.shiftKey || e.repeat) return;
			e.preventDefault();
			latest.current();
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, [key]);
}

/**
 * The chord as the person types it: "⌘K" on Apple platforms, "Ctrl K" elsewhere. Read after
 * mount, so the server's render and the first paint agree.
 */
export function useShortcutLabel(key = "K"): string {
	const [mac, setMac] = useState(false);
	useEffect(() => setMac(/Mac|iPhone|iPad/.test(navigator.platform)), []);
	return mac ? `⌘${key}` : `Ctrl ${key}`;
}
