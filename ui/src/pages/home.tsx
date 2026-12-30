// Home: what needs the person, each source at a glance, and what happened. While no source
// exists it is the setup.

import { useAtomRefresh, useAtomValue } from "@effect/atom-react";
import type { HomeView, SourceView } from "@rom-manager/contract";
import { EventFeed } from "@unom/app-ui/event-feed";
import { Badge } from "@unom/ui/badge";
import { Button } from "@unom/ui/button";
import Card from "@unom/ui/card";
import { Skeleton } from "@unom/ui/skeleton";
import { Spinner } from "@unom/ui/spinner";
import { AsyncResult } from "effect/reactivity";
import { CircleCheck, FolderPlus, RefreshCw, Server } from "lucide-react";
import { useState } from "react";
import { Gate } from "@/components/gate";
import { ProblemList } from "@/components/problem-list";
import {
	activityAtom,
	homeAtom,
	runSync,
	syncingAtom,
	useAction,
} from "@/data/atoms";
import { ago, bytes, plural } from "@/lib/format";
import type { PageProps } from "@/routes";

const PageSkeleton = () => (
	<div className="space-y-6">
		<Skeleton className="h-10 w-64" />
		<Skeleton className="h-32" />
		<div className="grid gap-card md:grid-cols-2">
			<Skeleton className="h-36" />
			<Skeleton className="h-36" />
		</div>
	</div>
);

const FirstRun = ({ navigate }: PageProps) => (
	<div className="space-y-6 py-10">
		<div className="space-y-2">
			<h2 className="text-2xl font-semibold">Bring your games in</h2>
			<p className="max-w-prose text-muted-foreground">
				Add a folder of ROMs on this host, or connect a RomM server. Each game
				lands in the Punktfunk library with its art, and launches in the
				emulator this host has for its system.
			</p>
		</div>
		<div className="grid gap-card md:grid-cols-2">
			<Card interactive className="space-y-3">
				<FolderPlus className="size-6 text-primary" />
				<div className="font-medium">Add a folder</div>
				<p className="text-sm text-muted-foreground">
					A folder of system folders, like <code>roms/snes</code>, or one folder
					for one system.
				</p>
				<Button onClick={() => navigate("sources")}>Add a folder</Button>
			</Card>
			<Card interactive className="space-y-3">
				<Server className="size-6 text-primary" />
				<div className="font-medium">Connect a RomM server</div>
				<p className="text-sm text-muted-foreground">
					Games download when you play them; saves, updates, DLC and firmware
					come along.
				</p>
				<Button onClick={() => navigate("sources")}>Connect a server</Button>
			</Card>
		</div>
	</div>
);

const SyncButton = () => {
	const syncing = useAtomValue(syncingAtom);
	const sync = useAction(runSync, "Couldn't sync the library.");
	const [busy, setBusy] = useState(false);
	const pending = syncing || busy;
	return (
		<Button
			disabled={pending}
			onClick={() => {
				setBusy(true);
				void sync({}).finally(() => setBusy(false));
			}}
		>
			{pending ? (
				<Spinner className="size-4" />
			) : (
				<RefreshCw className="size-4" />
			)}
			{pending ? "Syncing…" : "Sync now"}
		</Button>
	);
};

const NeedsYou = ({
	problems,
	navigate,
}: {
	problems: HomeView["problems"];
	navigate: PageProps["navigate"];
}) =>
	problems.length === 0 ? (
		<Card className="flex items-center gap-3 text-sm text-muted-foreground">
			<CircleCheck className="size-4 text-success" />
			Nothing needs you.
		</Card>
	) : (
		<Card>
			<div className="text-sm font-medium">Needs you ({problems.length})</div>
			<ProblemList problems={problems} navigate={navigate} />
		</Card>
	);

const SourceCard = ({
	source,
	onOpen,
}: {
	source: SourceView;
	onOpen: () => void;
}) => {
	const server = source.kind === "server";
	const lines = [
		`${plural(source.games, "game")} · ${plural(source.systems, "system")}`,
		server && source.downloadFolder
			? `${source.onHost} on this host${source.onHostBytes ? ` · ${bytes(source.onHostBytes)}` : ""}${source.freeBytes !== null ? ` of ${bytes(source.freeBytes)} free` : ""}`
			: null,
		`${server ? "listed" : "scanned"} ${ago(source.listedAt)}${server ? ` · saves ${source.saves ? "on" : "off"}` : ""}`,
	].filter((l): l is string => l !== null);
	return (
		<Card
			interactive
			className="cursor-pointer space-y-2"
			muted={!source.enabled}
		>
			<button
				type="button"
				onClick={onOpen}
				className="flex w-full min-w-0 items-center gap-2 text-left"
			>
				{server ? (
					<Server className="size-4 shrink-0 text-muted-foreground" />
				) : (
					<FolderPlus className="size-4 shrink-0 text-muted-foreground" />
				)}
				<span className="truncate font-medium">{source.name}</span>
				{server && source.version && (
					<span className="text-xs text-muted-foreground">
						RomM {source.version}
						{source.user ? ` · ${source.user}` : ""}
					</span>
				)}
				{source.error && (
					<Badge variant="error" size="sm" className="ml-auto">
						away
					</Badge>
				)}
			</button>
			{lines.map((l) => (
				<div key={l} className="text-sm text-muted-foreground">
					{l}
				</div>
			))}
			{source.error && <div className="text-sm text-error">{source.error}</div>}
		</Card>
	);
};

const Activity = () => {
	const result = useAtomValue(activityAtom);
	const lines = AsyncResult.isSuccess(result) ? result.value : [];
	return (
		<div className="space-y-2">
			<div className="text-sm font-medium">Activity</div>
			<EventFeed
				maxHeight="18rem"
				items={lines.map((l, i) => ({
					id: `${l.at}-${i}`,
					at: l.at,
					text: l.text,
					level: l.level,
				}))}
				empty={
					<span className="text-sm text-muted-foreground">
						Nothing has happened yet.
					</span>
				}
			/>
		</div>
	);
};

export const HomePage = ({ navigate }: PageProps) => {
	const result = useAtomValue(homeAtom);
	const retry = useAtomRefresh(homeAtom);
	return (
		<Gate result={result} skeleton={<PageSkeleton />} retry={retry}>
			{(home) =>
				home.sources.length === 0 ? (
					<FirstRun navigate={navigate} />
				) : (
					<div className="space-y-6">
						<div className="flex flex-wrap items-center gap-3">
							<div className="min-w-0 flex-1">
								<div className="text-lg font-semibold">
									{plural(home.games, "game")} ·{" "}
									{plural(home.systems, "system")}
								</div>
								<div className="text-sm text-muted-foreground">
									synced {ago(home.lastSync)}
								</div>
							</div>
							<SyncButton />
						</div>
						<NeedsYou problems={home.problems} navigate={navigate} />
						<div className="grid gap-card md:grid-cols-2">
							{home.sources.map((s) => (
								<SourceCard
									key={s.id}
									source={s}
									onOpen={() => navigate("sources")}
								/>
							))}
						</div>
						<Activity />
					</div>
				)
			}
		</Gate>
	);
};
