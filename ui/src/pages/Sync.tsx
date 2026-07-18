import { useState } from "react";
import { type Config, runSync, useStatusStream } from "../api.js";
import { Badge, Button, Card, useToast } from "../components.js";
import { useConfig } from "../hooks.js";

export const Sync = () => {
	const status = useStatusStream();
	const { config, setConfig, save, saving } = useConfig();
	const [syncing, setSyncing] = useState(false);
	const toast = useToast();

	const report = status?.lastReport;

	return (
		<>
			<Card
				title="Status"
				right={
					<Button
						primary
						disabled={syncing || status?.syncing}
						onClick={async () => {
							setSyncing(true);
							try {
								await runSync();
								toast("Synced");
							} catch (e) {
								toast(String(e));
							} finally {
								setSyncing(false);
							}
						}}
					>
						{syncing || status?.syncing ? "Syncing…" : "Sync now"}
					</Button>
				}
			>
				<div className="stats">
					<div className="stat">
						<span className="n">{status?.rootsConfigured ?? "—"}</span>
						<span className="l">ROM roots</span>
					</div>
					<div className="stat">
						<span className="n">{status?.lastSync?.count ?? "—"}</span>
						<span className="l">titles in library</span>
					</div>
					<div className="stat">
						<span className="n">{report?.skipped.length ?? "—"}</span>
						<span className="l">skipped</span>
					</div>
					<div className="stat">
						<span className="n" style={{ fontSize: 15, paddingTop: 6 }}>
							{status?.artProvider ? (
								<Badge tone="accent">{status.artProvider}</Badge>
							) : (
								"off"
							)}
						</span>
						<span className="l">art provider</span>
					</div>
				</div>
				{status?.lastSync && (
					<p className="subtle" style={{ marginTop: 12 }}>
						Last sync {new Date(status.lastSync.at).toLocaleString()} · OS{" "}
						{status.os}
					</p>
				)}
				{report?.overWarn && (
					<p style={{ color: "var(--warn)", marginTop: 8 }}>
						Large library ({report.included} entries) — reconcile is a single
						full-body PUT; watch host memory.
					</p>
				)}
				{report && report.warnings.length > 0 && (
					<details style={{ marginTop: 8 }}>
						<summary className="subtle">
							{report.warnings.length} warning(s)
						</summary>
						<ul>
							{report.warnings.slice(0, 20).map((w) => (
								<li key={w} className="subtle">
									{w}
								</li>
							))}
						</ul>
					</details>
				)}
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
						<Card title="Files">
							<p className="mono">{status.paths.config}</p>
							<p className="mono">{status.paths.cache}</p>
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

const ArtCard = ({ config, setConfig, save, saving }: CardProps) => {
	const toast = useToast();
	const art = config.art;
	const set = (patch: Partial<Config["art"]>) =>
		setConfig({ ...config, art: { ...art, ...patch } });
	return (
		<Card
			title="Box art"
			hint="SteamGridDB (like Steam ROM Manager) gives portrait + hero + logo + header with a free API key. Without a key, the keyless libretro-thumbnails fallback provides box art only."
			right={
				<Button
					primary
					disabled={saving}
					onClick={async () => (await save(config)) && toast("Saved")}
				>
					{saving ? "Saving…" : "Save"}
				</Button>
			}
		>
			<div className="row wrap" style={{ gap: 16 }}>
				<label className="field">
					<span>Enabled</span>
					<input
						type="checkbox"
						checked={art.enabled}
						onChange={(e) => set({ enabled: e.target.checked })}
					/>
				</label>
				<label className="field">
					<span>Provider</span>
					<select
						value={art.provider}
						onChange={(e) =>
							set({ provider: e.target.value as Config["art"]["provider"] })
						}
					>
						<option value="auto">auto (SteamGridDB if key set)</option>
						<option value="steamgriddb">SteamGridDB</option>
						<option value="libretro">libretro-thumbnails</option>
					</select>
				</label>
				<label className="field grow">
					<span>SteamGridDB API key</span>
					<input
						type="password"
						value={art.steamGridDbKey ?? ""}
						placeholder="from steamgriddb.com › profile › preferences"
						onChange={(e) =>
							set({ steamGridDbKey: e.target.value || undefined })
						}
					/>
				</label>
			</div>
		</Card>
	);
};

const SyncOptionsCard = ({ config, setConfig, save, saving }: CardProps) => {
	const toast = useToast();
	const sync = config.sync;
	const set = (patch: Partial<Config["sync"]>) =>
		setConfig({ ...config, sync: { ...sync, ...patch } });
	return (
		<Card
			title="Sync options"
			right={
				<Button
					primary
					disabled={saving}
					onClick={async () => (await save(config)) && toast("Saved — syncing")}
				>
					{saving ? "Saving…" : "Save & sync"}
				</Button>
			}
		>
			<div className="row wrap" style={{ gap: 16 }}>
				<label className="field">
					<span>Poll (minutes)</span>
					<input
						type="number"
						min={1}
						style={{ width: 90 }}
						value={sync.pollMinutes}
						onChange={(e) => set({ pollMinutes: Number(e.target.value) || 15 })}
					/>
				</label>
				<label className="field">
					<span>Watch filesystem</span>
					<input
						type="checkbox"
						checked={sync.watch}
						onChange={(e) => set({ watch: e.target.checked })}
					/>
				</label>
				<label className="field">
					<span>Max entries</span>
					<input
						type="number"
						min={1}
						style={{ width: 110 }}
						value={sync.maxEntries}
						onChange={(e) =>
							set({ maxEntries: Number(e.target.value) || 5000 })
						}
					/>
				</label>
				<label className="field">
					<span>Close emulator on stream end</span>
					<input
						type="checkbox"
						checked={sync.closeOnEnd}
						onChange={(e) => set({ closeOnEnd: e.target.checked })}
					/>
				</label>
				<label className="field grow">
					<span>Region-dedupe platforms (comma-separated ids)</span>
					<input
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
				</label>
			</div>
		</Card>
	);
};
