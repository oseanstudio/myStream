import { useEffect, useState } from "react";
import { getPlatforms, type Platform, type RomRoot } from "../api.js";
import { Button, Card, useToast } from "../components.js";
import { useConfig } from "../hooks.js";

export const Setup = () => {
	const { config, setConfig, save, saving } = useConfig();
	const [platforms, setPlatforms] = useState<Platform[]>([]);
	const toast = useToast();

	useEffect(() => {
		getPlatforms()
			.then(setPlatforms)
			.catch(() => {});
	}, []);

	if (!config) return <Card>Loading…</Card>;

	const roots = config.roots;
	const setRoots = (next: RomRoot[]) => setConfig({ ...config, roots: next });
	const update = (i: number, patch: Partial<RomRoot>) =>
		setRoots(roots.map((r, j) => (j === i ? { ...r, ...patch } : r)));

	return (
		<Card
			title="ROM roots"
			hint="Point each folder at the console platform its files belong to. Shared extensions (.iso, .bin) are resolved by the folder's platform."
			right={
				<Button
					primary
					disabled={saving}
					onClick={async () => {
						if (await save(config)) toast("Saved — syncing library");
					}}
				>
					{saving ? "Saving…" : "Save & sync"}
				</Button>
			}
		>
			{roots.length === 0 && (
				<p className="subtle" style={{ margin: "8px 0 16px" }}>
					No roots yet. Add a folder of ROMs to get started.
				</p>
			)}

			{roots.length > 0 && (
				<table>
					<thead>
						<tr>
							<th style={{ width: "45%" }}>Folder</th>
							<th style={{ width: "25%" }}>Platform</th>
							<th>Excludes (comma-separated globs)</th>
							<th />
						</tr>
					</thead>
					<tbody>
						{roots.map((root, i) => (
							<tr key={i}>
								<td>
									<input
										className="grow"
										style={{ width: "100%" }}
										value={root.dir}
										placeholder="/home/you/roms/snes"
										onChange={(e) => update(i, { dir: e.target.value })}
									/>
								</td>
								<td>
									<select
										value={root.platform}
										onChange={(e) => update(i, { platform: e.target.value })}
									>
										<option value="">— pick —</option>
										{platforms.map((p) => (
											<option key={p.id} value={p.id}>
												{p.name}
											</option>
										))}
									</select>
								</td>
								<td>
									<input
										style={{ width: "100%" }}
										value={(root.excludes ?? []).join(", ")}
										placeholder="*.sav, bios/**"
										onChange={(e) =>
											update(i, {
												excludes: e.target.value
													.split(",")
													.map((s) => s.trim())
													.filter(Boolean),
											})
										}
									/>
								</td>
								<td>
									<Button
										className="icon"
										onClick={() => setRoots(roots.filter((_, j) => j !== i))}
									>
										✕
									</Button>
								</td>
							</tr>
						))}
					</tbody>
				</table>
			)}

			<div style={{ marginTop: 12 }}>
				<Button onClick={() => setRoots([...roots, { dir: "", platform: "" }])}>
					+ Add root
				</Button>
			</div>
		</Card>
	);
};
