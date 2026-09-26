// Settings — subscribes the config draft (raw edits, resolved display values) +
// liveStatusAtom (the Files paths); mutates saveConfig via the sticky SaveBar.

import { useAtomRefresh, useAtomValue } from "@effect/atom-react";
import type { RawConfig } from "@rom-manager/contract";
import { SettingsGroup, SettingsRow } from "@unom/app-ui/settings";
import { CodeBlock } from "@unom/ui/code-block";
import { InputNumber } from "@unom/ui/form/input-number";
import { Switch } from "@unom/ui/form/switch";
import { Skeleton } from "@unom/ui/skeleton";
import { Gate } from "@/components/gate";
import { SaveBar } from "@/components/save-bar";
import { configAtom, liveStatusAtom, statusAtom } from "@/data/atoms";
import { useConfigDraft } from "@/data/drafts";
import type { PageProps } from "@/routes";

type SyncRaw = NonNullable<RawConfig["sync"]>;

const PageSkeleton = () => (
	<div className="space-y-6">
		<Skeleton className="h-52" />
		<Skeleton className="h-72" />
		<Skeleton className="h-40" />
	</div>
);

export const SettingsPage = (_: PageProps) => {
	const config = useAtomValue(configAtom);
	const retry = useAtomRefresh(configAtom);
	const status = useAtomValue(liveStatusAtom);
	const retryStatus = useAtomRefresh(statusAtom);
	const draft = useConfigDraft();
	const { resolved } = draft;

	const patchSync = (patch: Partial<SyncRaw>) =>
		draft.patch({ sync: { ...(draft.draft.sync ?? {}), ...patch } });

	return (
		<Gate result={config} skeleton={<PageSkeleton />} retry={retry}>
			{() => (
				<div className="space-y-6">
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
