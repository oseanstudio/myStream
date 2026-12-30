// Games: every title from the last scan, skipped ones with their reason. Search and filters
// run on the plugin; "Show more" grows the page and keeps the last one on screen meanwhile.

import { useAtomRefresh, useAtomValue } from "@effect/atom-react";
import type { GameRow, GamesPage as Page } from "@rom-manager/contract";
import { Badge } from "@unom/ui/badge";
import { Button } from "@unom/ui/button";
import Card from "@unom/ui/card";
import { EmptyState } from "@unom/ui/empty-state";
import { InputText } from "@unom/ui/form/input-text";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@unom/ui/form/select";
import { Skeleton } from "@unom/ui/skeleton";
import { AsyncResult } from "effect/reactivity";
import { Gamepad2, Search } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Gate } from "@/components/gate";
import { ProblemList } from "@/components/problem-list";
import { type GamesFilter, gamesAtom, sourcesAtom } from "@/data/atoms";
import { bytes } from "@/lib/format";
import { gameRoute, type PageProps } from "@/routes";

const STEP = 60;
const ALL = "all";

const STATES: ReadonlyArray<[string, string]> = [
	[ALL, "Every state"],
	["ready", "Ready"],
	["missing", "Not downloaded"],
	["downloading", "Downloading"],
	["skipped", "Can't play yet"],
	["hidden", "Hidden"],
];

const STATE_BADGE: Record<
	GameRow["state"],
	{ label: string; variant: "success" | "secondary" | "warn" | "outline" }
> = {
	ready: { label: "Ready", variant: "success" },
	missing: { label: "Not downloaded", variant: "secondary" },
	downloading: { label: "Downloading", variant: "secondary" },
	skipped: { label: "Can't play yet", variant: "warn" },
	hidden: { label: "Hidden", variant: "outline" },
};

const GridSkeleton = () => (
	<div className="grid grid-cols-2 gap-card sm:grid-cols-3 xl:grid-cols-5">
		{Array.from({ length: 10 }, (_, i) => (
			<Skeleton key={i} className="aspect-[3/4] w-full rounded-card" />
		))}
	</div>
);

const GameCard = ({ game, onOpen }: { game: GameRow; onOpen: () => void }) => {
	const badge = STATE_BADGE[game.state];
	return (
		<Card
			interactive
			padding={false}
			className="cursor-pointer overflow-hidden"
			muted={game.state === "hidden"}
		>
			<button
				type="button"
				onClick={onOpen}
				className="flex h-full w-full flex-col text-left"
			>
				<div className="relative aspect-[3/4] w-full bg-muted">
					{game.cover ? (
						<img
							src={game.cover}
							alt=""
							loading="lazy"
							className="size-full object-cover"
						/>
					) : (
						<Gamepad2 className="absolute inset-0 m-auto size-8 text-muted-foreground" />
					)}
					{game.conflicts > 0 && (
						<Badge variant="error" size="sm" className="absolute top-2 left-2">
							Save conflict
						</Badge>
					)}
				</div>
				<div className="space-y-1 p-3">
					<div className="line-clamp-2 text-sm font-medium">{game.title}</div>
					<div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
						<span>{game.systemName}</span>
						{game.bytes ? <span>· {bytes(game.bytes)}</span> : null}
					</div>
					{game.state !== "ready" && (
						<Badge variant={badge.variant} size="sm">
							{badge.label}
						</Badge>
					)}
					{game.reason && (
						<div className="text-xs text-muted-foreground">{game.reason}</div>
					)}
				</div>
			</button>
		</Card>
	);
};

const Filter = ({
	value,
	onChange,
	items,
	label,
}: {
	value: string | undefined;
	onChange: (v: string | undefined) => void;
	items: ReadonlyArray<[string, string]>;
	label: string;
}) => (
	<Select
		value={value ?? ALL}
		onValueChange={(v) => onChange(v === ALL ? undefined : v)}
	>
		<SelectTrigger className="w-44" aria-label={label}>
			<SelectValue />
		</SelectTrigger>
		<SelectContent>
			{items.map(([v, l]) => (
				<SelectItem key={v} value={v}>
					{l}
				</SelectItem>
			))}
		</SelectContent>
	</Select>
);

export const GamesPage = ({ navigate }: PageProps) => {
	const [text, setText] = useState("");
	const [filter, setFilter] = useState<GamesFilter>({ limit: STEP });
	useEffect(() => {
		const t = setTimeout(
			() =>
				setFilter((f) =>
					(f.q ?? "") === text.trim()
						? f
						: { ...f, q: text.trim() || undefined, limit: STEP },
				),
			250,
		);
		return () => clearTimeout(t);
	}, [text]);
	const atom = gamesAtom(JSON.stringify(filter));
	const result = useAtomValue(atom);
	const retry = useAtomRefresh(atom);
	const sources = useAtomValue(sourcesAtom);
	const sourceName = (id: string) =>
		(AsyncResult.isSuccess(sources)
			? sources.value.find((s) => s.id === id)?.name
			: undefined) ?? id;
	// The last page answered stays while a new filter loads.
	const last = useRef<Page | undefined>(undefined);
	if (AsyncResult.isSuccess(result)) last.current = result.value;
	const shown =
		AsyncResult.isSuccess(result) || !last.current
			? result
			: AsyncResult.success(last.current);
	const set = (patch: Partial<GamesFilter>) =>
		setFilter((f) => ({ ...f, ...patch, limit: STEP }));

	return (
		<div className="space-y-4">
			<div className="flex flex-wrap items-center gap-2">
				<div className="relative min-w-48 flex-1">
					<Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
					<InputText
						value={text}
						onChange={(e) => setText(e.target.value)}
						placeholder="Search games"
						className="pl-9"
						aria-label="Search games"
					/>
				</div>
				<Filter
					label="System"
					value={filter.system}
					onChange={(system) => set({ system })}
					items={[
						[ALL, "Every system"],
						...(last.current?.systems ?? []).map((s): [string, string] => [
							s.id,
							`${s.name} (${s.games})`,
						]),
					]}
				/>
				<Filter
					label="Source"
					value={filter.source}
					onChange={(source) => set({ source })}
					items={[
						[ALL, "Every source"],
						...(last.current?.sources ?? []).map((s): [string, string] => [
							s,
							sourceName(s),
						]),
					]}
				/>
				<Filter
					label="State"
					value={filter.state}
					onChange={(state) => set({ state })}
					items={STATES}
				/>
			</div>
			{last.current && last.current.problems.length > 0 && (
				<Card>
					<ProblemList problems={last.current.problems} navigate={navigate} />
				</Card>
			)}
			<Gate result={shown} skeleton={<GridSkeleton />} retry={retry}>
				{(page) =>
					page.items.length === 0 ? (
						<EmptyState
							icon={Gamepad2}
							title={
								filter.q || filter.system || filter.source || filter.state
									? "No game matches"
									: "No games yet"
							}
							description={
								filter.q || filter.system || filter.source || filter.state
									? "Try another search or filter."
									: "Add a folder or a RomM server under Sources, then sync."
							}
						/>
					) : (
						<div className="space-y-4">
							<div className="grid grid-cols-2 gap-card sm:grid-cols-3 xl:grid-cols-5">
								{page.items.map((g) => (
									<GameCard
										key={g.id}
										game={g}
										onOpen={() => navigate(gameRoute(g.id))}
									/>
								))}
							</div>
							<div className="flex items-center justify-between text-sm text-muted-foreground">
								<span>
									{page.items.length} of {page.total}
								</span>
								{page.items.length < page.total && (
									<Button
										variant="outline"
										onClick={() =>
											setFilter((f) => ({ ...f, limit: f.limit + STEP }))
										}
									>
										Show more
									</Button>
								)}
							</div>
						</div>
					)
				}
			</Gate>
		</div>
	);
};
