// Sources: each ROM folder and RomM server, one change at a time. A server signs in with a code
// approved in RomM; a pasted token is the other way. Each person on a seat of their own signs in
// the same way, under Accounts. A token never comes back to the page.

import { useAtomRefresh, useAtomValue } from "@effect/atom-react";
import type { RommCollection, SourceView } from "@rom-manager/contract";
import { ConfirmDialog } from "@unom/app-ui/confirm-dialog";
import { SettingsRow } from "@unom/app-ui/settings";
import { Badge } from "@unom/ui/badge";
import { Button } from "@unom/ui/button";
import Card from "@unom/ui/card";
import { Checkbox } from "@unom/ui/form/checkbox";
import { InputText } from "@unom/ui/form/input-text";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@unom/ui/form/select";
import { Switch } from "@unom/ui/form/switch";
import { Skeleton } from "@unom/ui/skeleton";
import { toast } from "@unom/ui/toast";
import { AsyncResult } from "effect/reactivity";
import { ExternalLink, FolderPlus, Server, Trash2 } from "lucide-react";
import { type FormEvent, useEffect, useState } from "react";
import { CommitInput } from "@/components/commit-input";
import { Gate } from "@/components/gate";
import {
	addSource,
	collectionsAtom,
	patchSource,
	platformsAtom,
	removeSource,
	signIn,
	signInAccount,
	signOutAccount,
	sourcesAtom,
	testSource,
	useAction,
} from "@/data/atoms";
import { ago, bytes, plural } from "@/lib/format";
import type { PageProps } from "@/routes";

const AUTO = "auto";
const ALLOW =
	"The host asks you to allow it in the console, under Library → Sources.";

const SystemSelect = ({
	value,
	onChange,
}: {
	value: string | null;
	onChange: (v: string | null) => void;
}) => {
	const platforms = useAtomValue(platformsAtom);
	const items = AsyncResult.isSuccess(platforms) ? platforms.value : [];
	return (
		<Select
			value={value ?? AUTO}
			onValueChange={(v) => onChange(v === AUTO ? null : v)}
		>
			<SelectTrigger className="w-64" aria-label="System">
				<SelectValue />
			</SelectTrigger>
			<SelectContent>
				<SelectItem value={AUTO}>Found from folder names</SelectItem>
				{items.map((p) => (
					<SelectItem key={p.id} value={p.id}>
						{p.name}
					</SelectItem>
				))}
			</SelectContent>
		</Select>
	);
};

const AddFolder = ({ onDone }: { onDone: () => void }) => {
	const add = useAction(addSource, "Couldn't add the folder.");
	const [dir, setDir] = useState("");
	const [platform, setPlatform] = useState<string | null>(null);
	const submit = (e: FormEvent) => {
		e.preventDefault();
		if (!dir.trim()) return;
		void add({
			payload: { kind: "folder", value: dir.trim(), platform },
		}).then((r) => {
			if (!r) return;
			toast.success("Folder added", { description: ALLOW });
			onDone();
		});
	};
	return (
		<Card>
			<form onSubmit={submit} className="space-y-3">
				<div className="font-medium">Add a folder</div>
				<p className="text-sm text-muted-foreground">
					A folder of system folders (<code>snes</code>, <code>psx</code>, …)
					needs nothing else. A folder of one system's games needs its system.
				</p>
				<div className="flex flex-wrap gap-2">
					<InputText
						value={dir}
						onChange={(e) => setDir(e.target.value)}
						placeholder="/mnt/games/roms"
						className="min-w-64 flex-1 font-mono"
						aria-label="Folder"
					/>
					<SystemSelect value={platform} onChange={setPlatform} />
					<Button type="submit" disabled={!dir.trim()}>
						Add
					</Button>
				</div>
			</form>
		</Card>
	);
};

const AddServer = ({ onDone }: { onDone: () => void }) => {
	const add = useAction(addSource, "Couldn't add the server.");
	const start = useAction(signIn, "Couldn't start the sign-in.");
	const [url, setUrl] = useState("");
	const submit = (e: FormEvent) => {
		e.preventDefault();
		if (!url.trim()) return;
		void add({ payload: { kind: "server", value: url.trim() } }).then(
			async (s) => {
				if (!s) return;
				onDone();
				await start({ params: { id: s.id } });
			},
		);
	};
	return (
		<Card>
			<form onSubmit={submit} className="space-y-3">
				<div className="font-medium">Connect a RomM server</div>
				<p className="text-sm text-muted-foreground">
					You approve this host in RomM with a code; no token to copy.
				</p>
				<div className="flex flex-wrap gap-2">
					<InputText
						value={url}
						onChange={(e) => setUrl(e.target.value)}
						placeholder="https://romm.example.lan"
						className="min-w-64 flex-1 font-mono"
						aria-label="Server address"
					/>
					<Button type="submit" disabled={!url.trim()}>
						Connect
					</Button>
				</div>
			</form>
		</Card>
	);
};

const Remove = ({ source }: { source: SourceView }) => {
	const remove = useAction(removeSource, "Couldn't remove the source.");
	return (
		<ConfirmDialog
			trigger={
				<Button variant="ghost" size="sm">
					<Trash2 className="size-4" />
					Remove
				</Button>
			}
			title={`Remove ${source.name}?`}
			description={
				source.kind === "server"
					? "Its games leave the library. Downloaded files stay on disk, and the server keeps its saves."
					: "Its games leave the library. The folder and its files stay as they are."
			}
			confirmLabel="Remove"
			destructive
			onConfirm={async () => {
				if (!(await remove({ params: { id: source.id } })))
					throw new Error("not removed");
			}}
		/>
	);
};

const Header = ({ source }: { source: SourceView }) => (
	<div className="flex flex-wrap items-center gap-2">
		{source.kind === "server" ? (
			<Server className="size-4 text-muted-foreground" />
		) : (
			<FolderPlus className="size-4 text-muted-foreground" />
		)}
		<span className="min-w-0 truncate font-mono font-medium">
			{source.name}
		</span>
		{source.version && (
			<Badge variant="outline" size="sm">
				RomM {source.version}
			</Badge>
		)}
		{source.error && (
			<Badge variant="error" size="sm">
				away
			</Badge>
		)}
		<span className="ml-auto" />
		<Remove source={source} />
	</div>
);

const FolderCard = ({ source }: { source: SourceView }) => {
	const patch = useAction(patchSource, "Couldn't change the folder.");
	return (
		<Card className="space-y-2">
			<Header source={source} />
			<div className="text-sm text-muted-foreground">
				{plural(source.games, "game")} · {plural(source.systems, "system")} ·
				scanned {ago(source.listedAt)}
			</div>
			<SettingsRow
				label="System"
				description="Leave it to the folder names, or name the one system it holds."
			>
				<SystemSelect
					value={source.platform}
					onChange={(platform) =>
						void patch({ params: { id: source.id }, payload: { platform } })
					}
				/>
			</SettingsRow>
		</Card>
	);
};

const SignInCode = ({
	code,
	url,
	expiresAt,
}: NonNullable<SourceView["signIn"]>) => (
	<div className="space-y-2 rounded-md border border-primary/40 bg-primary/5 p-4">
		<div className="text-sm">
			Approve this host in RomM with the code
			<span className="ml-2 rounded bg-muted px-2 py-0.5 font-mono text-lg tracking-widest">
				{code}
			</span>
		</div>
		<div className="flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
			<a
				href={url}
				target="_blank"
				rel="noreferrer"
				className="inline-flex items-center gap-1 text-primary underline-offset-4 hover:underline"
			>
				Open RomM
				<ExternalLink className="size-3.5" />
			</a>
			<span>
				Waiting for approval · the code works for{" "}
				{Math.max(1, Math.round((expiresAt - Date.now()) / 60_000))} min
			</span>
		</div>
	</div>
);

const signedInAs = (signedIn: boolean, user: string | null) =>
	signedIn ? `Signed in${user ? ` as ${user}` : ""}` : "Not signed in";

/** Whose saves sync as whom: the owner as this server's own sign-in, each profile as its own. */
const Accounts = ({ source }: { source: SourceView }) => {
	const start = useAction(signInAccount, "Couldn't start the sign-in.");
	const out = useAction(signOutAccount, "Couldn't sign out.");
	const id = source.id;
	return (
		<div className="space-y-2">
			<div className="text-sm font-medium">Accounts</div>
			<p className="text-sm text-muted-foreground">
				Each profile keeps its saves in the RomM account it signs in to here.
				Without one, a profile's saves stay on this host.
			</p>
			<ul className="divide-y divide-border rounded-md border border-border">
				<li className="flex flex-wrap items-center gap-2 px-3 py-2 text-sm">
					<span className="font-medium">Owner</span>
					<span className="text-muted-foreground">
						{signedInAs(source.signedIn, source.user)} · this server's sign-in
					</span>
				</li>
				{source.accounts.map((a) => (
					<li key={a.profile} className="space-y-2 px-3 py-2">
						<div className="flex flex-wrap items-center gap-2 text-sm">
							<span className="font-medium">{a.name}</span>
							<span className="text-muted-foreground">
								{a.gone
									? "No longer on this host"
									: a.shared
										? "Plays on the owner's desktop, with the owner's saves"
										: signedInAs(a.signedIn, a.user)}
							</span>
							<span className="ml-auto" />
							{a.shared && !a.signedIn ? null : a.signedIn ? (
								<Button
									size="sm"
									variant="outline"
									onClick={() =>
										void out({ params: { id, profile: a.profile } })
									}
								>
									Sign out
								</Button>
							) : (
								!a.signIn && (
									<Button
										size="sm"
										onClick={() =>
											void start({ params: { id, profile: a.profile } })
										}
									>
										Sign in
									</Button>
								)
							)}
						</div>
						{a.signIn && <SignInCode {...a.signIn} />}
					</li>
				))}
			</ul>
			{source.accounts.length === 0 && (
				<p className="text-sm text-muted-foreground">
					Every other profile on this host shows here.
				</p>
			)}
		</div>
	);
};

const refOf = (c: RommCollection) => `${c.kind}:${c.id}`;

/** The server's collections to check; saved together, so half a choice never syncs. */
const CollectionList = ({ source }: { source: SourceView }) => {
	const atom = collectionsAtom(source.id);
	const result = useAtomValue(atom);
	const retry = useAtomRefresh(atom);
	const save = useAction(patchSource, "Couldn't save the collections.");
	const saved = source.collections;
	const [draft, setDraft] = useState([...saved]);
	const dirty =
		draft.map(refOf).sort().join() !== saved.map(refOf).sort().join();
	return (
		<Gate
			result={result}
			skeleton={<Skeleton className="h-32" />}
			retry={retry}
		>
			{(there) => {
				const known = new Set(there.map(refOf));
				const gone = saved.filter((c) => !known.has(refOf(c)));
				if (there.length + gone.length === 0)
					return (
						<p className="text-sm text-muted-foreground">
							No collections on this server yet. Make one in RomM and it shows
							here.
						</p>
					);
				const rows = [...gone.map((c) => ({ ...c, roms: null })), ...there];
				return (
					<div className="space-y-2">
						<ul className="max-h-96 divide-y divide-border overflow-y-auto rounded-md border border-border">
							{rows.map(({ kind, id, name = `Collection ${id}`, roms }) => {
								const ref = refOf({ kind, id });
								return (
									<li key={ref}>
										<label className="flex flex-wrap items-center gap-2 px-3 py-2 text-sm">
											<Checkbox
												checked={draft.some((c) => refOf(c) === ref)}
												onCheckedChange={(c) =>
													setDraft((d) => [
														...d.filter((x) => refOf(x) !== ref),
														...(c === true ? [{ kind, id, name }] : []),
													])
												}
											/>
											<span className="font-medium">{name}</span>
											{kind === "smart" && (
												<Badge variant="outline" size="sm">
													Smart
												</Badge>
											)}
											<span className="text-muted-foreground">
												{roms === null
													? "No longer on the server"
													: plural(roms, "ROM")}
											</span>
										</label>
									</li>
								);
							})}
						</ul>
						<Button
							size="sm"
							disabled={!dirty || draft.length === 0}
							onClick={() =>
								void save({
									params: { id: source.id },
									payload: { collections: draft },
								})
							}
						>
							Save
						</Button>
					</div>
				);
			}}
		</Gate>
	);
};

/** What of the server is listed: all of it, or what the checked collections hold. */
const Listed = ({ source }: { source: SourceView }) => {
	const patch = useAction(patchSource, "Couldn't change what is listed.");
	const chosen = source.collections.length > 0;
	const [choosing, setChoosing] = useState(chosen);
	return (
		<>
			<SettingsRow
				label="Games to list"
				description="Everything on the server, or only what the RomM collections you check hold."
			>
				<Select
					value={choosing ? "chosen" : "all"}
					onValueChange={(v) => {
						setChoosing(v === "chosen");
						if (v === "all" && chosen)
							void patch({
								params: { id: source.id },
								payload: { collections: [] },
							}).then((r) => {
								if (!r) setChoosing(true);
							});
					}}
				>
					<SelectTrigger className="w-64" aria-label="Games to list">
						<SelectValue />
					</SelectTrigger>
					<SelectContent>
						<SelectItem value="all">Whole library</SelectItem>
						<SelectItem value="chosen">Chosen collections</SelectItem>
					</SelectContent>
				</Select>
			</SettingsRow>
			{choosing && (
				<CollectionList
					key={source.collections.map(refOf).join()}
					source={source}
				/>
			)}
		</>
	);
};

const ServerCard = ({ source }: { source: SourceView }) => {
	const patch = useAction(patchSource, "Couldn't change the server.");
	const start = useAction(signIn, "Couldn't start the sign-in.");
	const test = useAction(testSource, "Couldn't test the server.");
	const id = source.id;
	const status = signedInAs(source.signedIn, source.user);
	return (
		<Card className="space-y-2">
			<Header source={source} />
			<div className="text-sm text-muted-foreground">
				{status} · {plural(source.games, "game")} ·{" "}
				{plural(source.systems, "system")} · listed {ago(source.listedAt)}
			</div>
			{source.error && <div className="text-sm text-error">{source.error}</div>}
			{source.signIn ? (
				<SignInCode {...source.signIn} />
			) : (
				<div className="flex flex-wrap gap-2">
					<Button
						size="sm"
						variant={source.signedIn ? "outline" : "default"}
						onClick={() => void start({ params: { id } })}
					>
						{source.signedIn ? "Sign in again" : "Sign in"}
					</Button>
					<Button
						size="sm"
						variant="outline"
						onClick={() =>
							void test({ params: { id } }).then((r) => {
								if (!r) return;
								if (r.ok) toast.success(r.text);
								else toast.error(r.text);
							})
						}
					>
						Test
					</Button>
				</div>
			)}
			<SettingsRow
				label="Use this server"
				description="Off keeps it here but lists nothing from it."
			>
				<Switch
					checked={source.enabled}
					onCheckedChange={(c) =>
						void patch({ params: { id }, payload: { enabled: c === true } })
					}
				/>
			</SettingsRow>
			<SettingsRow
				label="Downloads go to"
				description={
					source.freeBytes !== null
						? `${source.onHost} games here · ${bytes(source.onHostBytes)} · ${bytes(source.freeBytes)} free`
						: "A folder on this host. Games download when you play them."
				}
			>
				<CommitInput
					key={source.downloadFolder ?? ""}
					label="Download folder"
					className="font-mono"
					placeholder="/mnt/games/romm"
					value={source.downloadFolder}
					onCommit={(downloadFolder) =>
						void patch({ params: { id }, payload: { downloadFolder } }).then(
							(r) => {
								if (r && downloadFolder)
									toast.success("Download folder set", { description: ALLOW });
							},
						)
					}
				/>
			</SettingsRow>
			<SettingsRow
				label="Server files on this host"
				description="Optional. When this host already sees the server's library folder, games play from there without a download."
			>
				<CommitInput
					key={source.libraryFolder ?? ""}
					label="Library folder"
					className="font-mono"
					placeholder="not mounted here"
					value={source.libraryFolder}
					onCommit={(libraryFolder) =>
						void patch({ params: { id }, payload: { libraryFolder } })
					}
				/>
			</SettingsRow>
			{source.signedIn && <Listed key={source.name} source={source} />}
			<SettingsRow
				label="List every version"
				description="Each region and revision on its own. Off lists a game once, as RomM's main version."
			>
				<Switch
					checked={source.allVersions}
					onCheckedChange={(c) =>
						void patch({
							params: { id },
							payload: { allVersions: c === true },
						})
					}
				/>
			</SettingsRow>
			<SettingsRow
				label="Keep saves on the server"
				description="Saves, memory cards and save states go up when a game ends and come down before it starts."
			>
				<Switch
					checked={source.saves}
					onCheckedChange={(c) =>
						void patch({ params: { id }, payload: { saves: c === true } })
					}
				/>
			</SettingsRow>
			{source.saves && <Accounts source={source} />}
			<SettingsRow
				label="Paste a token instead"
				description="A client API token made in RomM, for a server without device sign-in."
			>
				<CommitInput
					type="password"
					label="API token"
					className="font-mono"
					placeholder="rmm_…"
					value={null}
					onCommit={(token) => {
						if (token)
							void patch({ params: { id }, payload: { token } }).then((r) => {
								if (r) toast.success("Token saved");
							});
					}}
				/>
			</SettingsRow>
		</Card>
	);
};

const PageSkeleton = () => (
	<div className="space-y-4">
		<Skeleton className="h-10 w-72" />
		<Skeleton className="h-48" />
		<Skeleton className="h-48" />
	</div>
);

export const SourcesPage = (_: PageProps) => {
	const result = useAtomValue(sourcesAtom);
	const refresh = useAtomRefresh(sourcesAtom);
	const [adding, setAdding] = useState<"folder" | "server" | null>(null);
	const waiting =
		AsyncResult.isSuccess(result) &&
		result.value.some((s) => s.signIn || s.accounts.some((a) => a.signIn));
	// A sign-in lands in the plugin, not here: look again while one waits.
	useEffect(() => {
		if (!waiting) return;
		const t = setInterval(refresh, 3000);
		return () => clearInterval(t);
	}, [waiting, refresh]);
	return (
		<div className="space-y-4">
			<div className="flex flex-wrap gap-2">
				<Button
					variant={adding === "folder" ? "default" : "outline"}
					onClick={() => setAdding(adding === "folder" ? null : "folder")}
				>
					<FolderPlus className="size-4" />
					Add a folder
				</Button>
				<Button
					variant={adding === "server" ? "default" : "outline"}
					onClick={() => setAdding(adding === "server" ? null : "server")}
				>
					<Server className="size-4" />
					Connect a RomM server
				</Button>
			</div>
			{adding === "folder" && <AddFolder onDone={() => setAdding(null)} />}
			{adding === "server" && <AddServer onDone={() => setAdding(null)} />}
			<Gate result={result} skeleton={<PageSkeleton />} retry={refresh}>
				{(sources) =>
					sources.length === 0 && adding === null ? (
						<p className="text-sm text-muted-foreground">
							No source yet. Add a folder of ROMs on this host, or connect a
							RomM server.
						</p>
					) : (
						<div className="space-y-4">
							{sources.map((s) =>
								s.kind === "server" ? (
									<ServerCard key={s.id} source={s} />
								) : (
									<FolderCard key={s.id} source={s} />
								),
							)}
						</div>
					)
				}
			</Gate>
		</div>
	);
};
