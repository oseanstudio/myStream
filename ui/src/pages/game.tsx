// One game: its files, its saves (and a conflict to settle), and the emulator that plays it.

import { useAtomRefresh, useAtomValue } from "@effect/atom-react";
import type { GameView, SaveView } from "@rom-manager/contract";
import { SettingsGroup, SettingsRow } from "@unom/app-ui/settings";
import { Badge } from "@unom/ui/badge";
import { Button } from "@unom/ui/button";
import Card from "@unom/ui/card";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@unom/ui/form/select";
import { Skeleton } from "@unom/ui/skeleton";
import { AsyncResult } from "effect/reactivity";
import { ArrowLeft, Eye, EyeOff, TriangleAlert } from "lucide-react";
import { useState } from "react";
import { CommitInput } from "@/components/commit-input";
import { Gate } from "@/components/gate";
import {
	gameAtom,
	patchGame,
	resolveConflict,
	sourcesAtom,
	useAction,
} from "@/data/atoms";
import { ago, bytes } from "@/lib/format";
import type { PageProps } from "@/routes";

const AUTO = "auto";
const KIND: Record<string, string> = {
	game: "Game",
	update: "Update",
	dlc: "DLC",
	save: "Save",
	memcard: "Memory card",
	state: "Save state",
};

const PageSkeleton = () => (
	<div className="space-y-4">
		<Skeleton className="h-10 w-80" />
		<Skeleton className="h-32" />
		<Skeleton className="h-40" />
	</div>
);

const Conflict = ({ save, conflict }: { save: SaveView; conflict: string }) => {
	const resolve = useAction(resolveConflict, "Couldn't settle the conflict.");
	const [busy, setBusy] = useState(false);
	const keep = (k: "server" | "host") => {
		setBusy(true);
		void resolve({ params: { id: conflict }, payload: { keep: k } }).finally(
			() => setBusy(false),
		);
	};
	return (
		<div className="space-y-2 rounded-md border border-warn/40 bg-warn/5 p-3">
			<div className="flex items-center gap-2 text-sm font-medium">
				<TriangleAlert className="size-4 text-warn" />
				{save.name} changed here and on the server
			</div>
			<p className="text-sm text-muted-foreground">
				The copy you don't keep stays beside the save on this host, or as its
				own save on the server.
			</p>
			<div className="flex flex-wrap gap-2">
				<Button size="sm" disabled={busy} onClick={() => keep("host")}>
					Keep this host's ({ago(save.changed)})
				</Button>
				<Button
					size="sm"
					variant="outline"
					disabled={busy}
					onClick={() => keep("server")}
				>
					Keep the server's
				</Button>
			</div>
		</div>
	);
};

const Saves = ({ view }: { view: GameView }) => (
	<Card className="space-y-3">
		<div className="text-sm font-medium">Saves</div>
		{view.saves.length === 0 ? (
			<p className="text-sm text-muted-foreground">
				{view.savesNote ?? "No save yet."}
			</p>
		) : (
			<ul className="space-y-3">
				{view.saves.map((s) => (
					<li key={`${s.kind}/${s.name}`} className="space-y-2">
						<div className="flex flex-wrap items-center gap-2 text-sm">
							<span className="font-medium">{s.name}</span>
							<Badge variant="outline" size="sm">
								{KIND[s.kind] ?? s.kind}
								{s.shared ? " · shared" : ""}
							</Badge>
							<span className="text-muted-foreground">
								{bytes(s.bytes)} · changed {ago(s.changed)} ·{" "}
								{s.synced === null
									? "not synced yet"
									: `synced ${ago(s.synced)}`}
							</span>
						</div>
						{s.conflict && <Conflict save={s} conflict={s.conflict} />}
					</li>
				))}
				{view.savesNote && (
					<li className="text-sm text-muted-foreground">{view.savesNote}</li>
				)}
			</ul>
		)}
	</Card>
);

const Files = ({ view }: { view: GameView }) =>
	view.files.length === 0 ? null : (
		<Card className="space-y-3">
			<div className="text-sm font-medium">Files</div>
			<ul className="space-y-1.5 text-sm">
				{view.files.map((f) => (
					<li key={f.name} className="flex items-center gap-2">
						<Badge variant="outline" size="sm" className="w-20 justify-center">
							{KIND[f.kind] ?? f.kind}
						</Badge>
						<span className="min-w-0 flex-1 truncate">{f.name}</span>
						<span className="text-muted-foreground">{bytes(f.bytes)}</span>
						<Badge variant={f.here ? "success" : "secondary"} size="sm" dot>
							{f.here ? "here" : "downloads on play"}
						</Badge>
					</li>
				))}
			</ul>
			{view.addonsNote && (
				<p className="text-sm text-muted-foreground">{view.addonsNote}</p>
			)}
		</Card>
	);

const Emulator = ({ view }: { view: GameView }) => {
	const patch = useAction(patchGame, "Couldn't change the game.");
	const id = view.game.id;
	const auto =
		view.emulators.find((e) => e.id === view.emulator)?.name ?? view.emulator;
	return (
		<SettingsGroup title="Emulator">
			<SettingsRow
				label="Plays in"
				description="Automatic follows the system's choice under Systems."
			>
				<Select
					value={view.chosen ?? AUTO}
					onValueChange={(v) =>
						void patch({
							params: { id },
							payload: { emulator: v === AUTO ? null : v },
						})
					}
				>
					<SelectTrigger className="w-64" aria-label="Emulator">
						<SelectValue />
					</SelectTrigger>
					<SelectContent>
						<SelectItem value={AUTO}>
							Automatic{view.chosen ? "" : ` (${auto})`}
						</SelectItem>
						{view.emulators.map((e) => (
							<SelectItem key={e.id} value={e.id}>
								{e.name}
								{e.here ? "" : " — not on this host"}
							</SelectItem>
						))}
					</SelectContent>
				</Select>
			</SettingsRow>
			<SettingsRow
				label="Extra arguments"
				description="For an emulator you added yourself; the host starts its own without them. Advanced."
			>
				<CommitInput
					key={view.extraArgs ?? ""}
					label="Extra arguments"
					className="font-mono"
					value={view.extraArgs}
					onCommit={(extraArgs) =>
						void patch({ params: { id }, payload: { extraArgs } })
					}
				/>
			</SettingsRow>
		</SettingsGroup>
	);
};

export const GamePage = ({ id, navigate }: PageProps & { id: string }) => {
	const atom = gameAtom(id);
	const result = useAtomValue(atom);
	const retry = useAtomRefresh(atom);
	const sources = useAtomValue(sourcesAtom);
	const patch = useAction(patchGame, "Couldn't change the game.");
	return (
		<div className="space-y-4">
			<Button variant="ghost" size="sm" onClick={() => navigate("games")}>
				<ArrowLeft className="size-4" />
				Games
			</Button>
			<Gate result={result} skeleton={<PageSkeleton />} retry={retry}>
				{(view) => {
					const g = view.game;
					const hidden = g.state === "hidden";
					const source =
						(AsyncResult.isSuccess(sources)
							? sources.value.find((s) => s.id === g.source)?.name
							: undefined) ?? g.source;
					return (
						<div className="space-y-4">
							<div className="flex flex-wrap items-start gap-4">
								<div className="min-w-0 flex-1 space-y-1">
									<h2 className="text-2xl font-semibold">{g.title}</h2>
									<div className="text-sm text-muted-foreground">
										{g.systemName} · {source}
									</div>
								</div>
								<Button
									variant="outline"
									onClick={() =>
										void patch({ params: { id }, payload: { hidden: !hidden } })
									}
								>
									{hidden ? (
										<Eye className="size-4" />
									) : (
										<EyeOff className="size-4" />
									)}
									{hidden ? "Show in the library" : "Hide"}
								</Button>
							</div>
							{g.reason && (
								<Card className="flex items-center gap-3 text-sm">
									<TriangleAlert className="size-4 shrink-0 text-warn" />
									Not in the library: {g.reason}.
								</Card>
							)}
							<Files view={view} />
							<Saves view={view} />
							<Emulator view={view} />
						</div>
					);
				}}
			</Gate>
		</div>
	);
};
