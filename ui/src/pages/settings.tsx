// Settings: what is left once folders, servers and systems carry their own choices — folder
// watching, and the operator's own emulators under Advanced. The rest is `config.json` only.

import { useAtomRefresh, useAtomValue } from "@effect/atom-react";
import type { SettingsView } from "@rom-manager/contract";
import { SettingsGroup, SettingsRow } from "@unom/app-ui/settings";
import { Button } from "@unom/ui/button";
import { InputText } from "@unom/ui/form/input-text";
import { Switch } from "@unom/ui/form/switch";
import { Skeleton } from "@unom/ui/skeleton";
import { Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { Gate } from "@/components/gate";
import { patchSettings, settingsAtom, useAction } from "@/data/atoms";
import type { PageProps } from "@/routes";

type Custom = SettingsView["custom"][number];

const blank = (): Custom => ({
	id: "",
	name: "",
	template: "",
	supportsArchives: false,
});

/** The operator's own emulators; saved together, since a template may lean on another row. */
const CustomEmulators = ({ initial }: { initial: ReadonlyArray<Custom> }) => {
	const save = useAction(patchSettings, "Couldn't save the emulators.");
	const [rows, setRows] = useState<Custom[]>([...initial]);
	const dirty = JSON.stringify(rows) !== JSON.stringify(initial);
	const set = (i: number, patch: Partial<Custom>) =>
		setRows((r) => r.map((x, n) => (n === i ? { ...x, ...patch } : x)));
	const valid = rows.every(
		(r) => /^[a-z0-9][a-z0-9-]*$/.test(r.id) && r.name && r.template,
	);
	return (
		<SettingsGroup
			title="Your own emulators"
			description="An emulator Punktfunk doesn't know, run by its command: the program first, {rom} where the game goes. Extra arguments follow. Pick it for a system under Systems."
			footer={
				<div className="flex gap-2">
					<Button
						variant="outline"
						size="sm"
						onClick={() => setRows((r) => [...r, blank()])}
					>
						<Plus className="size-4" />
						Add
					</Button>
					<Button
						size="sm"
						disabled={!dirty || !valid}
						onClick={() => void save({ payload: { custom: rows } })}
					>
						Save
					</Button>
				</div>
			}
		>
			{rows.length === 0 ? (
				<p className="py-2 text-sm text-muted-foreground">None.</p>
			) : (
				rows.map((r, i) => (
					<div key={i} className="flex flex-wrap items-center gap-2 py-2">
						<InputText
							value={r.id}
							onChange={(e) => set(i, { id: e.target.value })}
							placeholder="id"
							className="w-32 font-mono"
							aria-label="Id"
						/>
						<InputText
							value={r.name}
							onChange={(e) => set(i, { name: e.target.value })}
							placeholder="Name"
							className="w-40"
							aria-label="Name"
						/>
						<InputText
							value={r.template}
							onChange={(e) => set(i, { template: e.target.value })}
							placeholder="/opt/emu/run --fullscreen {rom}"
							className="min-w-64 flex-1 font-mono"
							aria-label="Command"
						/>
						<label className="flex items-center gap-2 text-sm">
							<Switch
								checked={r.supportsArchives}
								onCheckedChange={(c) =>
									set(i, { supportsArchives: c === true })
								}
							/>
							zip/7z
						</label>
						<Button
							variant="ghost"
							size="icon"
							aria-label="Remove"
							onClick={() => setRows((x) => x.filter((_, n) => n !== i))}
						>
							<Trash2 className="size-4" />
						</Button>
					</div>
				))
			)}
		</SettingsGroup>
	);
};

export const SettingsPage = (_: PageProps) => {
	const result = useAtomValue(settingsAtom);
	const retry = useAtomRefresh(settingsAtom);
	const patch = useAction(patchSettings, "Couldn't change the setting.");
	return (
		<Gate
			result={result}
			skeleton={<Skeleton className="h-64" />}
			retry={retry}
		>
			{(s) => (
				<div className="space-y-6">
					<SettingsGroup title="Library">
						<SettingsRow
							label="Watch folders"
							description="Sync when a game is added or removed in a folder, not only on the schedule."
						>
							<Switch
								checked={s.watch}
								onCheckedChange={(c) =>
									void patch({ payload: { watch: c === true } })
								}
							/>
						</SettingsRow>
					</SettingsGroup>
					<CustomEmulators key={JSON.stringify(s.custom)} initial={s.custom} />
					<SettingsGroup
						title="Files"
						description="Polling, debounce and the library limits are set in the config file."
					>
						<SettingsRow label="Config">
							<code className="text-sm">{s.paths.config}</code>
						</SettingsRow>
						<SettingsRow label="Cache">
							<code className="text-sm">{s.paths.cache}</code>
						</SettingsRow>
					</SettingsGroup>
				</div>
			)}
		</Gate>
	);
};
