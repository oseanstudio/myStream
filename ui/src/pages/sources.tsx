// Sources — subscribes configAtom (via the draft) + platformsAtom; mutates saveConfig
// through the draft's save(). PathListEditor edits draft.roots in place.

import { useAtomRefresh, useAtomValue } from "@effect/atom-react";
import type { RawConfig } from "@rom-manager/contract";
import { PathListEditor } from "@unom/app-ui/path-list-editor";
import { SettingsGroup } from "@unom/app-ui/settings";
import { AnimatedButton } from "@unom/ui/button";
import { EmptyState } from "@unom/ui/empty-state";
import { InputText } from "@unom/ui/form/input-text";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@unom/ui/form/select";
import { Skeleton } from "@unom/ui/skeleton";
import { Spinner } from "@unom/ui/spinner";
import { AsyncResult } from "effect/unstable/reactivity";
import { FolderOpen } from "lucide-react";
import { useCallback, useState } from "react";
import { Gate } from "@/components/gate";
import { useFolderAccessRequest } from "@/data/access";
import { configAtom, platformsAtom } from "@/data/atoms";
import { useConfigDraft } from "@/data/drafts";
import type { PageProps } from "@/routes";

type RomRootRaw = NonNullable<RawConfig["roots"]>[number];

const PageSkeleton = () => (
	<div className="space-y-4">
		<Skeleton className="h-8 w-48" />
		<Skeleton className="h-64" />
	</div>
);

const PlatformSelect = ({
	value,
	onChange,
}: {
	value: string;
	onChange: (platform: string) => void;
}) => {
	const platforms = useAtomValue(platformsAtom);
	const items = AsyncResult.isSuccess(platforms) ? platforms.value : [];
	return (
		<Select value={value === "" ? undefined : value} onValueChange={onChange}>
			{/* Default size, not "sm": this trigger sits in a row with InputText, and `sm` is h-8
			    against the input's h-input-height. */}
			<SelectTrigger className="w-44 shrink-0">
				<SelectValue placeholder="Platform" />
			</SelectTrigger>
			<SelectContent>
				{items.map((platform) => (
					<SelectItem key={platform.id} value={platform.id}>
						{platform.name}
					</SelectItem>
				))}
			</SelectContent>
		</Select>
	);
};

/**
 * Comma-separated glob editor. Local text state so typing "a, b" isn't normalized
 * under the cursor; every keystroke still commits the parsed globs to the draft.
 */
const ExcludesInput = ({
	value,
	onCommit,
}: {
	value: ReadonlyArray<string>;
	onCommit: (globs: ReadonlyArray<string>) => void;
}) => {
	const [text, setText] = useState(() => value.join(", "));
	return (
		<InputText
			value={text}
			placeholder="exclude globs, comma-separated"
			className="w-56"
			onChange={(event) => {
				setText(event.target.value);
				onCommit(
					event.target.value
						.split(",")
						.map((glob) => glob.trim())
						.filter((glob) => glob.length > 0),
				);
			}}
		/>
	);
};

export const SourcesPage = (_: PageProps) => {
	const config = useAtomValue(configAtom);
	const retry = useAtomRefresh(configAtom);
	const requestFolders = useFolderAccessRequest();
	const onSaved = useCallback(
		(baseline: RawConfig, saved: RawConfig) => {
			const before = new Set((baseline.roots ?? []).map((root) => root.dir));
			const added = (saved.roots ?? [])
				.map((root) => root.dir)
				.filter((dir) => !before.has(dir));
			requestFolders(added);
		},
		[requestFolders],
	);
	const draft = useConfigDraft(onSaved);
	return (
		<Gate result={config} skeleton={<PageSkeleton />} retry={retry}>
			{() => (
				<SettingsGroup
					title="ROM folders"
					description="Each folder is scanned for one platform's ROMs. Exclude globs skip files inside it."
					footer={
						<AnimatedButton
							disabled={!draft.dirty || draft.saving}
							onClick={draft.save}
							whileTap={{ scale: 0.97 }}
						>
							{draft.saving ? <Spinner className="size-4" /> : null}
							Save
						</AnimatedButton>
					}
				>
					<PathListEditor<RomRootRaw>
						items={draft.draft.roots ?? []}
						onChange={(roots) => draft.patch({ roots })}
						path={{
							get: (root) => root.dir,
							set: (root, dir) => ({ ...root, dir }),
							placeholder: "/path/to/roms",
						}}
						makeItem={(dir) => ({ dir, platform: "" })}
						addLabel="Add ROM folder"
						empty={
							<EmptyState
								icon={FolderOpen}
								title="No ROM folders"
								description="Add the folder your ROMs live in — one folder per platform."
							/>
						}
						renderExtras={(root, _index, update) => (
							<>
								<PlatformSelect
									value={root.platform}
									onChange={(platform) => update({ ...root, platform })}
								/>
								<ExcludesInput
									value={root.excludes ?? []}
									onCommit={(globs) => {
										// `excludes` is an optionalKey — omit it entirely when empty.
										const { excludes: _drop, ...rest } = root;
										update(
											globs.length > 0 ? { ...rest, excludes: globs } : rest,
										);
									}}
								/>
							</>
						)}
					/>
				</SettingsGroup>
			)}
		</Gate>
	);
};
