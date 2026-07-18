import { toast } from "@unom/ui/toast";
import { RefreshCw } from "lucide-react";
import type { ReactNode } from "react";
import { useState } from "react";
import { type Config, runSync, useStatusStream } from "../api.js";
import { Badge } from "../components/ui/badge.js";
import { Button } from "../components/ui/button.js";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "../components/ui/card.js";
import { Input, Select } from "../components/ui/input.js";
import { useConfig } from "../hooks.js";

const Stat = ({ n, label }: { n: ReactNode; label: string }) => (
	<div className="rounded-card bg-secondary/40 px-4 py-3">
		<div className="text-2xl font-semibold">{n}</div>
		<div className="text-xs text-muted-foreground">{label}</div>
	</div>
);

export const Sync = () => {
	const status = useStatusStream();
	const { config, setConfig, save, saving } = useConfig();
	const [syncing, setSyncing] = useState(false);
	const report = status?.lastReport;

	return (
		<>
			<Card>
				<CardHeader className="flex-row items-start justify-between gap-4">
					<div className="space-y-1.5">
						<CardTitle>Status</CardTitle>
						<CardDescription>
							{status?.lastSync
								? `Last sync ${new Date(status.lastSync.at).toLocaleString()} · ${status.os}`
								: "Not synced yet."}
						</CardDescription>
					</div>
					<Button
						size="sm"
						disabled={syncing || status?.syncing}
						onClick={async () => {
							setSyncing(true);
							try {
								await runSync();
								toast.success("Synced");
							} catch (e) {
								toast.error(String(e));
							} finally {
								setSyncing(false);
							}
						}}
					>
						<RefreshCw className="size-4" />
						{syncing || status?.syncing ? "Syncing…" : "Sync now"}
					</Button>
				</CardHeader>
				<CardContent className="space-y-3">
					<div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
						<Stat n={status?.rootsConfigured ?? "—"} label="ROM roots" />
						<Stat n={status?.lastSync?.count ?? "—"} label="in library" />
						<Stat n={report?.skipped.length ?? "—"} label="skipped" />
						<Stat
							n={
								status?.artProvider ? (
									<Badge variant="brand">{status.artProvider}</Badge>
								) : (
									<span className="text-base text-muted-foreground">off</span>
								)
							}
							label="art provider"
						/>
					</div>
					{report?.overWarn && (
						<p className="text-sm text-amber-400">
							Large library ({report.included} entries) — reconcile is one
							full-body PUT; watch host memory.
						</p>
					)}
					{report && report.warnings.length > 0 && (
						<details>
							<summary className="cursor-pointer text-sm text-muted-foreground">
								{report.warnings.length} warning(s)
							</summary>
							<ul className="mt-1 list-disc pl-5 text-xs text-muted-foreground">
								{report.warnings.slice(0, 20).map((w) => (
									<li key={w}>{w}</li>
								))}
							</ul>
						</details>
					)}
				</CardContent>
			</Card>

			{config && (
				<>
					<ArtCard
						config={config}
						setConfig={setConfig}
						save={save}
						saving={saving}
					/>
					<SyncOptionsCard
						config={config}
						setConfig={setConfig}
						save={save}
						saving={saving}
					/>
					{status && (
						<Card>
							<CardHeader className="space-y-1.5">
								<CardTitle>Files</CardTitle>
								<CardDescription className="font-mono text-xs">
									{status.paths.config}
									<br />
									{status.paths.cache}
								</CardDescription>
							</CardHeader>
						</Card>
					)}
				</>
			)}
		</>
	);
};

interface CardProps {
	config: Config;
	setConfig: (c: Config) => void;
	save: (c: Config) => Promise<boolean>;
	saving: boolean;
}

const Field = ({ label, children }: { label: string; children: ReactNode }) => (
	<label className="space-y-1 text-xs text-muted-foreground">
		<span>{label}</span>
		{children}
	</label>
);

const ArtCard = ({ config, setConfig, save, saving }: CardProps) => {
	const art = config.art;
	const set = (patch: Partial<Config["art"]>) =>
		setConfig({ ...config, art: { ...art, ...patch } });
	return (
		<Card>
			<CardHeader className="flex-row items-start justify-between gap-4">
				<div className="space-y-1.5">
					<CardTitle>Box art</CardTitle>
					<CardDescription>
						SteamGridDB (like Steam ROM Manager) gives portrait + hero + logo +
						header with a free API key. Without a key, the keyless
						libretro-thumbnails fallback provides box art only.
					</CardDescription>
				</div>
				<Button
					size="sm"
					disabled={saving}
					onClick={async () => (await save(config)) && toast.success("Saved")}
				>
					{saving ? "Saving…" : "Save"}
				</Button>
			</CardHeader>
			<CardContent className="flex flex-wrap items-end gap-4">
				<label className="flex items-center gap-2 text-sm">
					<input
						type="checkbox"
						checked={art.enabled}
						onChange={(e) => set({ enabled: e.target.checked })}
					/>
					Enabled
				</label>
				<Field label="Provider">
					<Select
						className="w-56"
						value={art.provider}
						onChange={(e) =>
							set({ provider: e.target.value as Config["art"]["provider"] })
						}
					>
						<option value="auto">auto (SteamGridDB if key set)</option>
						<option value="steamgriddb">SteamGridDB</option>
						<option value="libretro">libretro-thumbnails</option>
					</Select>
				</Field>
				<Field label="SteamGridDB API key">
					<Input
						className="w-80"
						type="password"
						value={art.steamGridDbKey ?? ""}
						placeholder="steamgriddb.com › profile › preferences"
						onChange={(e) =>
							set({ steamGridDbKey: e.target.value || undefined })
						}
					/>
				</Field>
			</CardContent>
		</Card>
	);
};

const SyncOptionsCard = ({ config, setConfig, save, saving }: CardProps) => {
	const sync = config.sync;
	const set = (patch: Partial<Config["sync"]>) =>
		setConfig({ ...config, sync: { ...sync, ...patch } });
	return (
		<Card>
			<CardHeader className="flex-row items-start justify-between gap-4">
				<CardTitle>Sync options</CardTitle>
				<Button
					size="sm"
					disabled={saving}
					onClick={async () =>
						(await save(config)) && toast.success("Saved — syncing")
					}
				>
					{saving ? "Saving…" : "Save & sync"}
				</Button>
			</CardHeader>
			<CardContent className="flex flex-wrap items-end gap-4">
				<Field label="Poll (minutes)">
					<Input
						className="w-24"
						type="number"
						min={1}
						value={sync.pollMinutes}
						onChange={(e) => set({ pollMinutes: Number(e.target.value) || 15 })}
					/>
				</Field>
				<Field label="Max entries">
					<Input
						className="w-28"
						type="number"
						min={1}
						value={sync.maxEntries}
						onChange={(e) =>
							set({ maxEntries: Number(e.target.value) || 5000 })
						}
					/>
				</Field>
				<label className="flex items-center gap-2 pb-1.5 text-sm">
					<input
						type="checkbox"
						checked={sync.watch}
						onChange={(e) => set({ watch: e.target.checked })}
					/>
					Watch filesystem
				</label>
				<label className="flex items-center gap-2 pb-1.5 text-sm">
					<input
						type="checkbox"
						checked={sync.closeOnEnd}
						onChange={(e) => set({ closeOnEnd: e.target.checked })}
					/>
					Close emulator on stream end
				</label>
				<Field label="Region-dedupe platforms (comma ids)">
					<Input
						className="w-64"
						value={sync.dedupeRegions.join(", ")}
						placeholder="snes, genesis"
						onChange={(e) =>
							set({
								dedupeRegions: e.target.value
									.split(",")
									.map((s) => s.trim())
									.filter(Boolean),
							})
						}
					/>
				</Field>
			</CardContent>
		</Card>
	);
};
