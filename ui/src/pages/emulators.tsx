// Emulators — subscribes emulatorsAtom + platformsAtom + the config draft; mutates
// runDetect (re-detect) and saveConfig (per-platform launch overrides, via the draft).

import { useAtomRefresh, useAtomSet, useAtomValue } from "@effect/atom-react";
import type {
	DetectedEmulator,
	EmulatorsPayload,
	Platform,
	RawConfig,
} from "@rom-manager/contract";
import { SettingsGroup, SettingsRow } from "@unom/app-ui/settings";
import { Badge } from "@unom/ui/badge";
import { Button } from "@unom/ui/button";
import Card from "@unom/ui/card";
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
import { toast } from "@unom/ui/toast";
import { Cause, Exit } from "effect";
import { AsyncResult } from "effect/unstable/reactivity";
import { Lock, Plus, RefreshCw } from "lucide-react";
import { useMemo, useState } from "react";
import { EmulatorEditor } from "@/components/emulator-editor";
import { Gate } from "@/components/gate";
import { SaveBar } from "@/components/save-bar";
import { useFolderAccessRequest } from "@/data/access";
import {
	emulatorsAtom,
	platformsAtom,
	RUN_DETECT_KEYS,
	runDetect,
} from "@/data/atoms";
import { useConfigDraft } from "@/data/drafts";
import { errorText } from "@/lib/errors";
import type { PageProps } from "@/routes";

type PlatformLaunchRaw = NonNullable<RawConfig["platformLaunch"]>[string];

const PageSkeleton = () => (
	<div className="space-y-6">
		<Skeleton className="h-64" />
		<Skeleton className="h-80" />
	</div>
);

/** Display names for known emulator ids that are not currently detected (id fallback). */
const EMULATOR_LABELS: Record<string, string> = {
	retroarch: "RetroArch",
	dolphin: "Dolphin",
	pcsx2: "PCSX2",
	duckstation: "DuckStation",
	ppsspp: "PPSSPP",
	mgba: "mGBA",
	melonds: "melonDS",
	flycast: "Flycast",
	xemu: "xemu",
	azahar: "Azahar",
	ryujinx: "Ryujinx",
	eden: "Eden",
	"xenia-canary": "Xenia Canary",
	shadps4: "shadPS4",
	supermodel: "Supermodel",
};

const emulatorLabel = (id: string, detected?: DetectedEmulator): string =>
	detected?.name ?? EMULATOR_LABELS[id] ?? id;

/** The host's answer to the install this plugin asked for, in the operator's words. */
const requestText = (outcome: string | undefined): string | undefined => {
	switch (outcome) {
		case "pending":
			return "Asked the host to install it — allow it in the console under Library → Sources.";
		case "granted":
			return "The host installed it — re-detect to pick it up.";
		case "denied":
			return "The host was told not to install it. Forget that under Library → Sources to ask again.";
		case "refused:not_offered":
			return "The host can't install it on this system.";
		default:
			return undefined;
	}
};

type RosterRow = {
	readonly id: string;
	readonly name: string;
	readonly detected: DetectedEmulator | undefined;
};

/**
 * The emulator roster the page renders: every detected emulator plus every emulator
 * any platform's default launch references (the API only ships detected ones — the
 * full definition catalog is plugin-internal).
 */
const useRoster = (
	emulators: EmulatorsPayload,
	platforms: ReadonlyArray<Platform>,
): ReadonlyArray<RosterRow> =>
	useMemo(() => {
		const detectedById = new Map(
			emulators.detected.map((emulator) => [emulator.id, emulator]),
		);
		const ids = new Set<string>(detectedById.keys());
		for (const platform of platforms) ids.add(platform.defaultLaunch.emulator);
		return [...ids]
			.map((id) => ({
				id,
				name: emulatorLabel(id, detectedById.get(id)),
				detected: detectedById.get(id),
			}))
			.sort((a, b) =>
				a.detected === b.detected || (a.detected && b.detected)
					? a.name.localeCompare(b.name)
					: a.detected
						? -1
						: 1,
			);
	}, [emulators, platforms]);

const DetectButton = () => {
	const detectResult = useAtomValue(runDetect);
	const detect = useAtomSet(runDetect, { mode: "promiseExit" });
	const pending = AsyncResult.isWaiting(detectResult);
	const onDetect = () => {
		void detect({ reactivityKeys: [...RUN_DETECT_KEYS] }).then((exit) => {
			if (Exit.isSuccess(exit)) {
				toast.success(
					`Detection finished — ${exit.value.detected.length} ${exit.value.detected.length === 1 ? "emulator" : "emulators"} found`,
				);
			} else {
				toast.error("Detection failed", {
					description: errorText(Cause.squash(exit.cause)),
				});
			}
		});
	};
	return (
		<Button variant="outline" onClick={onDetect} disabled={pending}>
			{pending ? (
				<Spinner className="size-4" />
			) : (
				<RefreshCw className="size-4" />
			)}
			Re-detect
		</Button>
	);
};

/** Opens the custom-emulator editor. The config always accepted these; nothing could author one. */
const AddEmulatorButton = () => {
	const [open, setOpen] = useState(false);
	return (
		<>
			<Button variant="outline" onClick={() => setOpen(true)}>
				<Plus className="size-4" />
				Add emulator
			</Button>
			{open ? (
				<EmulatorEditor
					existing={undefined}
					open={open}
					onOpenChange={setOpen}
				/>
			) : null}
		</>
	);
};

/**
 * Emulators the runner can SEE but not read. On Windows the plugin runner is
 * `NT AUTHORITY\LocalService`, which holds no ACE inside a user profile — so an emulator under
 * `%APPDATA%` looks exactly like one that is not installed. Each row sends its folder to the
 * host's operator-review queue.
 */
const BlockedList = ({ blocked }: { blocked: EmulatorsPayload["blocked"] }) => {
	const requestFolders = useFolderAccessRequest();
	if (blocked.length === 0) return null;
	return (
		<Card>
			<div className="mb-2 flex items-center gap-2">
				<Lock className="size-4 text-muted-foreground" aria-hidden />
				<h2 className="text-lg font-semibold tracking-tight">
					Found, but not readable
				</h2>
			</div>
			<p className="text-sm text-muted-foreground">
				These are installed. The plugin runner has no permission to read them,
				so they cannot be detected — ask the host to review each folder.
			</p>
			<div className="mt-3 divide-y divide-border">
				{blocked.map((b) => (
					<div
						key={b.path}
						className="flex items-center justify-between gap-3 py-3"
					>
						<p className="truncate font-mono text-xs">{b.path}</p>
						<Button
							variant="outline"
							size="sm"
							onClick={() => requestFolders([b.path])}
						>
							Request access
						</Button>
					</div>
				))}
			</div>
		</Card>
	);
};

const DetectedList = ({
	emulators,
	platforms,
}: {
	emulators: EmulatorsPayload;
	platforms: ReadonlyArray<Platform>;
}) => {
	const roster = useRoster(emulators, platforms);
	return (
		<Card>
			<div className="mb-2 flex items-center justify-between gap-3">
				<div>
					<h2 className="text-lg font-semibold tracking-tight">
						Detected emulators
					</h2>
					<p className="text-sm text-muted-foreground">
						{emulators.detectedAt === null
							? "Not scanned yet"
							: `Last scan ${new Date(emulators.detectedAt).toLocaleString()}`}
					</p>
				</div>
				<div className="flex items-center gap-2">
					<AddEmulatorButton />
					<DetectButton />
				</div>
			</div>
			<div className="divide-y divide-border">
				{roster.map((row) => (
					<div key={row.id} className="flex items-center gap-3 py-3">
						<div className="min-w-0 flex-1">
							<div className="flex flex-wrap items-center gap-2">
								<span className="font-medium">{row.name}</span>
								{row.detected !== undefined ? (
									<Badge variant="success" size="sm" dot>
										detected · {row.detected.via}
									</Badge>
								) : (
									<Badge variant="outline" size="sm">
										not found
									</Badge>
								)}
								{row.detected?.contested === true ? (
									<Badge variant="warn" size="sm">
										contested
									</Badge>
								) : null}
								{(row.detected?.cores?.length ?? 0) > 0 ? (
									<Badge variant="outline" size="sm">
										{row.detected?.cores?.length} cores
									</Badge>
								) : null}
							</div>
							{row.detected?.exePath ? (
								<p className="mt-0.5 truncate font-mono text-xs text-muted-foreground">
									{row.detected.exePath}
								</p>
							) : null}
							{row.detected === undefined &&
							requestText(emulators.requests[row.id]) ? (
								<p className="mt-0.5 text-xs text-muted-foreground">
									{requestText(emulators.requests[row.id])}
								</p>
							) : null}
							{row.detected === undefined &&
							!requestText(emulators.requests[row.id]) ? (
								<p className="mt-0.5 text-xs text-muted-foreground">
									Not found. A portable copy? Use Add emulator with this id and
									the path to its program.
								</p>
							) : null}
							{row.id === "retroarch"
								? Object.entries(emulators.requests)
										.filter(([key]) => key.startsWith("core:"))
										.map(([key, outcome]) => (
											<p
												key={key}
												className="mt-0.5 text-xs text-muted-foreground"
											>
												Core {key.slice("core:".length)}:{" "}
												{requestText(outcome) ?? outcome}
											</p>
										))
								: null}
						</div>
					</div>
				))}
			</div>
		</Card>
	);
};

const PLATFORM_DEFAULT = "__default";

const LaunchRow = ({
	platform,
	emulators,
	launch,
	onChange,
}: {
	platform: Platform;
	emulators: EmulatorsPayload;
	launch: PlatformLaunchRaw | undefined;
	onChange: (launch: PlatformLaunchRaw | undefined) => void;
}) => {
	const effectiveEmulator = launch?.emulator ?? platform.defaultLaunch.emulator;
	const detected = emulators.detected.find(
		(emulator) => emulator.id === effectiveEmulator,
	);
	const cores = detected?.cores ?? [];
	const defaultCore =
		launch?.emulator === undefined ||
		launch.emulator === platform.defaultLaunch.emulator
			? platform.defaultLaunch.core
			: undefined;
	const description =
		platform.defaultLaunch.core === undefined
			? `default: ${emulatorLabel(platform.defaultLaunch.emulator)}`
			: `default: ${emulatorLabel(platform.defaultLaunch.emulator)} · ${platform.defaultLaunch.core}`;
	return (
		<SettingsRow label={platform.name} description={description}>
			<div className="flex flex-wrap items-center justify-end gap-2">
				<Select
					value={launch?.emulator ?? PLATFORM_DEFAULT}
					onValueChange={(value) =>
						onChange(
							value === PLATFORM_DEFAULT ? undefined : { emulator: value },
						)
					}
				>
					<SelectTrigger className="w-44">
						<SelectValue />
					</SelectTrigger>
					<SelectContent>
						<SelectItem value={PLATFORM_DEFAULT}>Platform default</SelectItem>
						{emulators.detected.map((emulator) => (
							<SelectItem key={emulator.id} value={emulator.id}>
								{emulator.name}
							</SelectItem>
						))}
					</SelectContent>
				</Select>
				{cores.length > 0 ? (
					<Select
						value={launch?.core ?? defaultCore}
						onValueChange={(core) =>
							onChange({ emulator: effectiveEmulator, ...launch, core })
						}
					>
						<SelectTrigger className="w-44">
							<SelectValue placeholder="Core" />
						</SelectTrigger>
						<SelectContent>
							{cores.map((core) => (
								<SelectItem key={core} value={core}>
									{core}
								</SelectItem>
							))}
						</SelectContent>
					</Select>
				) : null}
				<InputText
					value={launch?.extraArgs ?? ""}
					placeholder="extra args"
					className="w-36"
					onChange={(event) => {
						const extraArgs = event.target.value;
						// `extraArgs` is an optionalKey — omit it when cleared.
						const { extraArgs: _drop, ...rest } = launch ?? {
							emulator: effectiveEmulator,
						};
						onChange(
							extraArgs.length > 0 ? { ...rest, extraArgs } : { ...rest },
						);
					}}
				/>
			</div>
		</SettingsRow>
	);
};

const EmulatorsContent = ({
	emulators,
	platforms,
}: {
	emulators: EmulatorsPayload;
	platforms: ReadonlyArray<Platform>;
}) => {
	const draft = useConfigDraft();
	const setLaunch = (
		platformId: string,
		launch: PlatformLaunchRaw | undefined,
	) => {
		const platformLaunch = { ...(draft.draft.platformLaunch ?? {}) };
		if (launch === undefined) delete platformLaunch[platformId];
		else platformLaunch[platformId] = launch;
		draft.patch({ platformLaunch });
	};
	return (
		<div className="space-y-6">
			<BlockedList blocked={emulators.blocked} />
			<DetectedList emulators={emulators} platforms={platforms} />
			<SettingsGroup
				title="Per-platform launch"
				description="Override which emulator (and core) launches each platform's games."
			>
				{platforms.map((platform) => (
					<LaunchRow
						key={platform.id}
						platform={platform}
						emulators={emulators}
						launch={draft.draft.platformLaunch?.[platform.id]}
						onChange={(launch) => setLaunch(platform.id, launch)}
					/>
				))}
			</SettingsGroup>
			<SaveBar
				dirty={draft.dirty}
				saving={draft.saving}
				onSave={draft.save}
				onDiscard={draft.discard}
			/>
		</div>
	);
};

export const EmulatorsPage = (_: PageProps) => {
	const emulators = useAtomValue(emulatorsAtom);
	const platforms = useAtomValue(platformsAtom);
	const retryEmulators = useAtomRefresh(emulatorsAtom);
	const retryPlatforms = useAtomRefresh(platformsAtom);
	const combined = AsyncResult.all({ emulators, platforms });
	return (
		<Gate
			result={combined}
			skeleton={<PageSkeleton />}
			retry={() => {
				retryEmulators();
				retryPlatforms();
			}}
		>
			{({ emulators: e, platforms: p }) => (
				<EmulatorsContent emulators={e} platforms={p} />
			)}
		</Gate>
	);
};
