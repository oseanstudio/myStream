// Overview — subscribes liveStatusAtom (SSE-fresh engine status) + statusEventsAtom;
// mutates runSync. Before the Playnite exporter has written anything (no export file), it
// renders the two-step onboarding instead: that is the state every new install starts in.

import { useAtomRefresh, useAtomSet, useAtomValue } from "@effect/atom-react";
import {
	type EngineStatus,
	EXPORTER_VERSION,
	exporterOutdated,
} from "@playnite/contract";
import { EventFeed } from "@unom/app-ui/event-feed";
import { StatCard } from "@unom/app-ui/stat-card";
import {
	Accordion,
	AccordionContent,
	AccordionItem,
	AccordionTrigger,
} from "@unom/ui/accordion";
import { AnimatedButton, Button } from "@unom/ui/button";
import Card from "@unom/ui/card";
import { CodeBlock } from "@unom/ui/code-block";
import { EmptyState } from "@unom/ui/empty-state";
import { Skeleton } from "@unom/ui/skeleton";
import { Spinner } from "@unom/ui/spinner";
import { toast } from "@unom/ui/toast";
import { Cause, Exit } from "effect";
import { AsyncResult } from "effect/unstable/reactivity";
import {
	Download,
	Image,
	Library,
	PlugZap,
	RefreshCw,
	TriangleAlert,
	Users,
} from "lucide-react";
import { Gate } from "@/components/gate";
import {
	liveStatusAtom,
	RUN_SYNC_KEYS,
	runSync,
	statusAtom,
	statusEventsAtom,
} from "@/data/atoms";
import { errorText } from "@/lib/errors";
import { LATEST_RELEASE_URL } from "@/lib/links";
import type { PageProps } from "@/routes";

const PageSkeleton = () => (
	<div className="space-y-6">
		<div className="grid grid-cols-2 gap-card xl:grid-cols-4">
			<Skeleton className="h-28" />
			<Skeleton className="h-28" />
			<Skeleton className="h-28" />
			<Skeleton className="h-28" />
		</div>
		<Skeleton className="h-10 w-40" />
		<Skeleton className="h-56" />
	</div>
);

/**
 * The state a fresh install is in: this plugin runs, the Playnite half does not yet.
 *
 * The screen every new user meets, so it has to answer "what do I do now" without leaving the
 * console. It used to name `punktfunk-sync.pext` and stop there — no hint that the file is a
 * download, let alone where from — which left the only route to it as: guess it lives on the repo,
 * find the CI page, open the newest run, unzip an artifact.
 */
const FirstRun = ({ status }: { status: EngineStatus }) => (
	<div className="space-y-6">
		<EmptyState
			icon={PlugZap}
			title="Waiting for Playnite"
			description={
				"This half of the plugin is running. The other half — the Punktfunk Sync extension — lives inside Playnite and writes your library out on every change. Download it below, double-click the .pext to install it, and restart Playnite; your games appear here within seconds, no configuration needed."
			}
			action={
				<Button asChild>
					{/* The console frames plugin UIs cross-origin with `allow-popups`, so a new tab is
					    the one navigation that works from in here. */}
					<a href={LATEST_RELEASE_URL} target="_blank" rel="noreferrer">
						<Download className="size-4" />
						Download punktfunk-sync.pext
					</a>
				</Button>
			}
			className="py-16"
		/>
		<Card>
			<h2 className="mb-1 text-lg font-semibold tracking-tight">
				Where we're looking
			</h2>
			<p className="mb-3 text-sm text-muted-foreground">
				The exporter drops the library into the first path below — the inbox the
				host's de-privileged plugin runner is allowed to read. The rest are
				Playnite data directories we also probe.
			</p>
			<CodeBlock copy>{status.location.candidates.join("\n")}</CodeBlock>
		</Card>
	</div>
);

const exportAge = (status: EngineStatus): string => {
	if (status.location.mtime === null) return "no export yet";
	const minutes = Math.max(
		0,
		Math.round((Date.now() - status.location.mtime) / 60_000),
	);
	if (minutes === 0) return "written just now";
	if (minutes < 60) return `written ${minutes} min ago`;
	if (minutes < 60 * 24) return `written ${Math.round(minutes / 60)} h ago`;
	return `written ${Math.round(minutes / (60 * 24))} d ago`;
};

const lastSyncHint = (status: EngineStatus): string => {
	if (status.lastSync === null) return "never synced";
	const minutes = Math.max(
		0,
		Math.round((Date.now() - status.lastSync.at) / 60_000),
	);
	if (minutes === 0) return "synced just now";
	if (minutes < 60) return `synced ${minutes} min ago`;
	return `synced ${Math.round(minutes / 60)} h ago`;
};

const SyncButton = ({ status }: { status: EngineStatus }) => {
	const syncResult = useAtomValue(runSync);
	const sync = useAtomSet(runSync, { mode: "promiseExit" });
	const pending = status.syncing || AsyncResult.isWaiting(syncResult);
	const onSync = () => {
		void sync({ reactivityKeys: [...RUN_SYNC_KEYS] }).then((exit) => {
			if (Exit.isSuccess(exit)) {
				toast.success(
					`Sync complete — ${exit.value.included} ${exit.value.included === 1 ? "title" : "titles"} in the library`,
				);
			} else {
				toast.error("Sync failed", {
					description: errorText(Cause.squash(exit.cause)),
				});
			}
		});
	};
	return (
		<AnimatedButton
			onClick={onSync}
			disabled={pending}
			whileTap={{ scale: 0.97 }}
		>
			{pending ? (
				<Spinner className="size-4" />
			) : (
				<RefreshCw className="size-4" />
			)}
			{pending ? "Syncing…" : "Sync now"}
		</AnimatedButton>
	);
};

/** A readable export that failed to decode — schema skew, truncation, a foreign file. */
const ExportProblem = ({ status }: { status: EngineStatus }) => {
	if (status.exportError === null) return null;
	return (
		<Card className="border-error/40">
			<div className="flex items-start gap-3">
				<TriangleAlert className="mt-0.5 size-4 shrink-0 text-error" />
				<div className="space-y-1">
					<p className="text-sm font-medium">Can't read the Playnite export</p>
					<p className="text-sm text-muted-foreground">{status.exportError}</p>
				</div>
			</div>
		</Card>
	);
};

/**
 * Playnite is installed but its data dir is closed to the plugin runner. The fix is the exporter,
 * NOT a permission grant: the exporter writes to the host's ingest inbox, which this account can
 * already read — that is the whole reason the ingest lane exists.
 */
const UnreadableDir = ({ status }: { status: EngineStatus }) => {
	const dir = status.location.deniedDir;
	if (dir === null) return null;
	return (
		<Card className="border-warn/40">
			<div className="flex items-start gap-3">
				<TriangleAlert className="mt-0.5 size-4 shrink-0 text-warn" />
				<div className="space-y-1">
					<p className="text-sm font-medium">
						Playnite is installed, but this plugin can't read it
					</p>
					<p className="text-sm text-muted-foreground">
						<span className="font-mono text-xs">{dir}</span> exists and the
						plugin runner has no permission to read it. Install the Punktfunk
						exporter extension in Playnite — it writes to the host's ingest
						inbox, which needs no permission change.
					</p>
				</div>
			</div>
		</Card>
	);
};

/** Playnite runs an older exporter than the one released with this plugin. Updating the plugin
 *  never updates the extension inside Playnite, so this is the only place the user hears of it. */
const ExporterOutdated = ({ status }: { status: EngineStatus }) => {
	if (status.playnite === null) return null;
	const version = status.playnite.exporterVersion;
	if (!exporterOutdated(version)) return null;
	return (
		<Card className="border-warn/40">
			<div className="flex flex-wrap items-start justify-between gap-4">
				<div className="flex items-start gap-3">
					<TriangleAlert className="mt-0.5 size-4 shrink-0 text-warn" />
					<div className="space-y-1">
						<p className="text-sm font-medium">
							Update Punktfunk Sync in Playnite
						</p>
						<p className="text-sm text-muted-foreground">
							Playnite runs{" "}
							{version === null ? "an older version" : `version ${version}`} of
							the extension, but this plugin expects {EXPORTER_VERSION}, so
							newer features stay off. Download the new .pext, double-click it,
							and restart Playnite.
						</p>
					</div>
				</div>
				<Button asChild variant="outline">
					<a href={LATEST_RELEASE_URL} target="_blank" rel="noreferrer">
						<Download className="size-4" />
						Download punktfunk-sync.pext
					</a>
				</Button>
			</div>
		</Card>
	);
};

const Warnings = ({ status }: { status: EngineStatus }) => {
	const warnings = status.lastReport?.warnings ?? [];
	if (warnings.length === 0) return null;
	return (
		<Card padding={false} className="overflow-hidden">
			<Accordion type="single" collapsible>
				<AccordionItem value="warnings" className="border-b-0">
					<AccordionTrigger className="px-5 py-4 text-warn">
						<span className="flex items-center gap-2">
							<TriangleAlert className="size-4" />
							{warnings.length} {warnings.length === 1 ? "warning" : "warnings"}{" "}
							from the last sync
						</span>
					</AccordionTrigger>
					<AccordionContent className="px-5 pb-4">
						<ul className="space-y-1.5 text-sm text-muted-foreground">
							{warnings.map((warning) => (
								<li key={warning} className="flex gap-2">
									<span aria-hidden className="text-warn">
										•
									</span>
									{warning}
								</li>
							))}
						</ul>
					</AccordionContent>
				</AccordionItem>
			</Accordion>
		</Card>
	);
};

const ActivityFeed = () => {
	const events = useAtomValue(statusEventsAtom);
	return (
		<Card>
			<h2 className="mb-3 text-lg font-semibold tracking-tight">Activity</h2>
			<EventFeed
				items={events}
				maxHeight="16rem"
				empty="Waiting for engine events…"
			/>
		</Card>
	);
};

const Dashboard = ({ status }: { status: EngineStatus }) => {
	const report = status.lastReport;
	const inLibrary = status.lastSync?.count ?? report?.included ?? 0;
	const skipped = report?.skipped.length ?? 0;
	const sources = Object.keys(report?.perSource ?? {}).length;
	return (
		<div className="space-y-6">
			<div className="grid grid-cols-2 gap-card xl:grid-cols-4">
				<StatCard
					label="In library"
					value={inLibrary}
					icon={Library}
					hint={lastSyncHint(status)}
				/>
				<StatCard
					label="Sources"
					value={sources}
					icon={Users}
					hint={
						sources === 0
							? "nothing synced yet"
							: Object.entries(report?.perSource ?? {})
									.sort((a, b) => b[1] - a[1])
									.slice(0, 3)
									.map(([source, n]) => `${source} ${n}`)
									.join(" · ")
					}
				/>
				<StatCard
					label="Skipped"
					value={skipped}
					icon={TriangleAlert}
					tone={skipped > 0 ? "warn" : "default"}
					hint={skipped > 0 ? "see Library for reasons" : "nothing skipped"}
				/>
				<StatCard
					label="Cover art"
					value={status.artMode}
					icon={Image}
					tone={status.artMode === "off" ? "default" : "success"}
					hint={
						status.artMode === "host"
							? "served by the host"
							: status.artMode === "dataurl"
								? "inlined in the payload"
								: "covers disabled"
					}
				/>
			</div>
			<Card>
				<div className="flex flex-wrap items-center justify-between gap-4">
					<div className="space-y-1">
						<p className="text-sm font-medium">
							Exporter connected
							{status.playnite?.version !== null &&
							status.playnite?.version !== undefined
								? ` — Playnite ${status.playnite.version}`
								: ""}
						</p>
						<p className="text-sm text-muted-foreground">
							{status.location.viaIngest
								? "Reading the host ingest inbox"
								: "Reading Playnite's ExtensionsData"}{" "}
							· {exportAge(status)}
							{report !== null ? ` · ${report.considered} games exported` : ""}
						</p>
					</div>
					<SyncButton status={status} />
				</div>
			</Card>
			<ExportProblem status={status} />
			<UnreadableDir status={status} />
			<ExporterOutdated status={status} />
			<Warnings status={status} />
			<ActivityFeed />
		</div>
	);
};

export const OverviewPage = (_: PageProps) => {
	const status = useAtomValue(liveStatusAtom);
	const retry = useAtomRefresh(statusAtom);
	return (
		<Gate result={status} skeleton={<PageSkeleton />} retry={retry}>
			{(s) =>
				s.location.file === null ? (
					<FirstRun status={s} />
				) : (
					<Dashboard status={s} />
				)
			}
		</Gate>
	);
};
