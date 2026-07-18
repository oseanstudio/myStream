import { toast } from "@unom/ui/toast";
import { Plus, X } from "lucide-react";
import { useEffect, useState } from "react";
import { getPlatforms, type Platform, type RomRoot } from "../api.js";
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

export const Setup = () => {
	const { config, setConfig, save, saving } = useConfig();
	const [platforms, setPlatforms] = useState<Platform[]>([]);

	useEffect(() => {
		getPlatforms()
			.then(setPlatforms)
			.catch(() => {});
	}, []);

	if (!config)
		return <Card className="p-6 text-muted-foreground">Loading…</Card>;

	const roots = config.roots;
	const setRoots = (next: RomRoot[]) => setConfig({ ...config, roots: next });
	const update = (i: number, patch: Partial<RomRoot>) =>
		setRoots(roots.map((r, j) => (j === i ? { ...r, ...patch } : r)));

	const onSave = async () => {
		if (await save(config)) toast.success("Saved — syncing library");
		else toast.error("Save failed");
	};

	return (
		<Card>
			<CardHeader className="flex-row items-start justify-between gap-4">
				<div className="space-y-1.5">
					<CardTitle>ROM roots</CardTitle>
					<CardDescription>
						Point each folder at the console platform its files belong to.
						Shared extensions (.iso, .bin) are resolved by the folder's
						platform.
					</CardDescription>
				</div>
				<Button size="sm" disabled={saving} onClick={onSave}>
					{saving ? "Saving…" : "Save & sync"}
				</Button>
			</CardHeader>
			<CardContent className="space-y-3">
				{roots.length === 0 && (
					<p className="text-sm text-muted-foreground">
						No roots yet. Add a folder of ROMs to get started.
					</p>
				)}

				{roots.map((root, i) => (
					<div
						key={i}
						className="grid grid-cols-[1fr_180px_1fr_auto] items-center gap-2"
					>
						<Input
							value={root.dir}
							placeholder="/home/you/roms/snes"
							onChange={(e) => update(i, { dir: e.target.value })}
						/>
						<Select
							value={root.platform}
							onChange={(e) => update(i, { platform: e.target.value })}
						>
							<option value="">— platform —</option>
							{platforms.map((p) => (
								<option key={p.id} value={p.id}>
									{p.name}
								</option>
							))}
						</Select>
						<Input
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
						<Button
							variant="ghost"
							size="icon"
							onClick={() => setRoots(roots.filter((_, j) => j !== i))}
							aria-label="Remove root"
						>
							<X className="size-4" />
						</Button>
					</div>
				))}

				<Button
					variant="outline"
					size="sm"
					onClick={() => setRoots([...roots, { dir: "", platform: "" }])}
				>
					<Plus className="size-4" /> Add root
				</Button>
			</CardContent>
		</Card>
	);
};
