// Settings — subscribes the config draft (raw edits, resolved display values) +
// liveStatusAtom (the Files paths); mutates saveConfig via the sticky SaveBar.

import { useAtomRefresh, useAtomValue } from "@effect/atom-react";
import type { RawConfig } from "@rom-manager/contract";
import { SettingsGroup, SettingsRow } from "@unom/app-ui/settings";
import { CodeBlock } from "@unom/ui/code-block";
import { InputNumber } from "@unom/ui/form/input-number";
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
import { Gate } from "@/components/gate";
import { SaveBar } from "@/components/save-bar";
import { configAtom, liveStatusAtom, statusAtom } from "@/data/atoms";
import { useConfigDraft } from "@/data/drafts";
import type { PageProps } from "@/routes";

type ArtRaw = NonNullable<RawConfig["art"]>;
type SyncRaw = NonNullable<RawConfig["sync"]>;

const PageSkeleton = () => (
	<div className="space-y-6">
		<Skeleton className="h-52" />
		<Skeleton className="h-72" />
		<Skeleton className="h-40" />
	</div>
);

const PROVIDERS = ["auto", "steamgriddb", "libretro"] as const;

export const SettingsPage = (_: PageProps) => {
	const config = useAtomValue(configAtom);
	const retry = useAtomRefresh(configAtom);
	const status = useAtomValue(liveStatusAtom);
	const retryStatus = useAtomRefresh(statusAtom);
	const draft = useConfigDraft();
	const { resolved } = draft;

	const patchArt = (patch: Partial<ArtRaw>) =>
		draft.patch({ art: { ...(draft.draft.art ?? {}), ...patch } });
	const patchSync = (patch: Partial<SyncRaw>) =>
		draft.patch({ sync: { ...(draft.draft.sync ?? {}), ...patch } });

	const provider = resolved?.art.provider ?? "auto";

	return (
		<Gate result={config} skeleton={<PageSkeleton />} retry={retry}>
			{() => (
				<div className="space-y-6">
					<SettingsGroup
						title="Artwork"
						description="Cover art for library entries — fetched at sync time, cached on disk."
					>
						<SettingsRow
							label="Fetch artwork"
							description="Look up portraits, heroes, and logos for scanned games."
						>
							<Switch
								checked={resolved?.art.enabled ?? true}
								onCheckedChange={(checked) =>
									patchArt({ enabled: checked === true })
								}
							/>
						</SettingsRow>
						<SettingsRow
							label="Provider"
							description="auto prefers SteamGridDB when a key is set, libretro otherwise."
						>
							<Select
								value={provider}
								onValueChange={(value) =>
									patchArt({ provider: value as ArtRaw["provider"] })
								}
							>
								<SelectTrigger size="sm" className="w-44">
									<SelectValue />
								</SelectTrigger>
								<SelectContent>
									{PROVIDERS.map((p) => (
										<SelectItem key={p} value={p}>
											{p}
										</SelectItem>
									))}
								</SelectContent>
							</Select>
						</SettingsRow>
						{provider !== "libretro" ? (
							<SettingsRow
								label="SteamGridDB API key"
								description="From steamgriddb.com — stored in the plugin's config file."
							>
								<InputText
									type="password"
									autoComplete="off"
									className="w-64"
									value={draft.draft.art?.steamGridDbKey ?? ""}
									placeholder="API key"
									onChange={(event) => {
										const key = event.target.value;
										// optionalKey — omit when cleared.
										const { steamGridDbKey: _drop, ...rest } =
											draft.draft.art ?? {};
										draft.patch({
											art:
												key.length > 0
													? { ...rest, steamGridDbKey: key }
													: rest,
										});
									}}
								/>
							</SettingsRow>
						) : null}
					</SettingsGroup>

					<SettingsGroup
						title="Sync"
						description="When and how the scanner reconciles your folders into the library."
					>
						<SettingsRow
							label="Watch folders"
							description="React to file changes immediately (polling stays on as the fallback)."
						>
							<Switch
								checked={resolved?.sync.watch ?? true}
								onCheckedChange={(checked) =>
									patchSync({ watch: checked === true })
								}
							/>
						</SettingsRow>
						<SettingsRow
							label="Poll interval"
							description="Minutes between full re-scans."
						>
							<InputNumber
								className="w-28"
								min={1}
								value={resolved?.sync.pollMinutes ?? 15}
								onChange={(pollMinutes) => patchSync({ pollMinutes })}
							/>
						</SettingsRow>
						<SettingsRow
							label="Debounce"
							description="Milliseconds to wait after a file event before re-scanning."
						>
							<InputNumber
								className="w-28"
								min={0}
								step={100}
								value={resolved?.sync.debounceMs ?? 2000}
								onChange={(debounceMs) => patchSync({ debounceMs })}
							/>
						</SettingsRow>
						<SettingsRow
							label="Warn threshold"
							description="Warn when the library grows past this many entries."
						>
							<InputNumber
								className="w-28"
								min={1}
								value={resolved?.sync.warnEntries ?? 2000}
								onChange={(warnEntries) => patchSync({ warnEntries })}
							/>
						</SettingsRow>
						<SettingsRow
							label="Max entries"
							description="Hard cap — entries beyond it are truncated."
						>
							<InputNumber
								className="w-28"
								min={1}
								value={resolved?.sync.maxEntries ?? 5000}
								onChange={(maxEntries) => patchSync({ maxEntries })}
							/>
						</SettingsRow>
						<SettingsRow
							label="Close game on stream end"
							description="Stop the emulator when the streaming session ends."
						>
							<Switch
								checked={resolved?.sync.closeOnEnd ?? false}
								onCheckedChange={(checked) =>
									patchSync({ closeOnEnd: checked === true })
								}
							/>
						</SettingsRow>
					</SettingsGroup>

					<SettingsGroup
						title="Files"
						description="Where this plugin keeps its state on the host."
					>
						<Gate
							result={status}
							skeleton={<Skeleton className="h-20" />}
							retry={retryStatus}
						>
							{(s) => (
								<CodeBlock copy>
									{`dir:    ${s.paths.dir}\nconfig: ${s.paths.config}\ncache:  ${s.paths.cache}`}
								</CodeBlock>
							)}
						</Gate>
					</SettingsGroup>

					<SaveBar
						dirty={draft.dirty}
						saving={draft.saving}
						onSave={draft.save}
						onDiscard={draft.discard}
					/>
				</div>
			)}
		</Gate>
	);
};
