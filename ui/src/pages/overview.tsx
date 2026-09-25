// Overview — subscribes liveStatusAtom (SSE-fresh engine status) + statusEventsAtom;
// mutates runSync. First run (no roots) renders the onboarding hero instead.

import { useAtomRefresh, useAtomSet, useAtomValue } from "@effect/atom-react";
import type { EngineStatus } from "@rom-manager/contract";
import { EventFeed } from "@unom/app-ui/event-feed";
import { StatCard } from "@unom/app-ui/stat-card";
import {
	Accordion,
	AccordionContent,
	AccordionItem,
	AccordionTrigger,
} from "@unom/ui/accordion";
import { AnimatedButton } from "@unom/ui/button";
import Card from "@unom/ui/card";
import { EmptyState } from "@unom/ui/empty-state";
import { Skeleton } from "@unom/ui/skeleton";
import { Spinner } from "@unom/ui/spinner";
import { toast } from "@unom/ui/toast";
import { Cause, Exit } from "effect";
import { AsyncResult } from "effect/unstable/reactivity";
import {
	FolderOpen,
	FolderSearch,
	Image,
	Library,
	RefreshCw,
	TriangleAlert,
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
import type { PageProps } from "@/routes";

const PageSkeleton = () => (
	<div className="space-y-6">
		<div className="grid grid-cols-2 gap-card xl:grid-cols-3">
			<Skeleton className="h-28" />
			<Skeleton className="h-28" />
			<Skeleton className="h-28" />
		</div>
		<Skeleton className="h-10 w-40" />
		<Skeleton className="h-56" />
	</div>
);

const FirstRun = ({ navigate }: PageProps) => (
	<EmptyState
		icon={FolderSearch}
		title="No ROM sources yet"
		description={
			"Three steps to a streaming retro library: add a ROM folder, pick the platform its files belong to, then sync — every game lands in your Punktfunk library with art and a launch command."
		}
		action={
			<AnimatedButton
				whileHover={{ scale: 1.03 }}
				whileTap={{ scale: 0.97 }}
				onClick={() => navigate("sources")}
			>
				Add your first ROM folder
			</AnimatedButton>
		}
		className="py-20"
	/>
);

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

const Warnings = ({ status }: { status: EngineStatus }) => {
	const report = status.lastReport;
	if (report === null) return null;
	const count = report.warnings.length + (report.overWarn ? 1 : 0);
	if (count === 0) return null;
	return (
		<Card padding={false} className="overflow-hidden">
			<Accordion type="single" collapsible>
				<AccordionItem value="warnings" className="border-b-0">
					<AccordionTrigger className="px-5 py-4 text-warn">
						<span className="flex items-center gap-2">
							<TriangleAlert className="size-4" />
							{count} {count === 1 ? "warning" : "warnings"} from the last sync
						</span>
					</AccordionTrigger>
					<AccordionContent className="px-5 pb-4">
						<ul className="space-y-1.5 text-sm text-muted-foreground">
							{report.warnings.map((warning) => (
								<li key={warning} className="flex gap-2">
									<span aria-hidden className="text-warn">
										•
									</span>
									{warning}
								</li>
							))}
							{report.overWarn ? (
								<li className="flex gap-2">
									<span aria-hidden className="text-warn">
										•
									</span>
									The library is over the configured warning threshold (
									{report.included} entries) — consider region dedupe or
									excludes.
								</li>
							) : null}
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

/** Covers and details come from the host's Art & Metadata sources, not from this plugin. */
const CoversNotice = () => (
	<Card>
		<div className="flex items-start gap-3">
			<Image className="mt-0.5 size-5 shrink-0 text-muted-foreground" />
			<div className="space-y-1 text-sm">
				<p className="font-medium">
					Covers come from Art &amp; Metadata sources
				</p>
				<p className="text-muted-foreground">
					Install Libretro for box art and details, and SteamGridDB with an API
					key for the rest: in the punktfunk console, Plugins → Browse. Choose a
					game's cover on its page there.
				</p>
			</div>
		</div>
	</Card>
);

const Dashboard = ({ status }: { status: EngineStatus }) => {
	const inLibrary = status.lastSync?.count ?? status.lastReport?.included ?? 0;
	const skipped = status.lastReport?.skipped.length ?? 0;
	return (
		<div className="space-y-6">
			<div className="grid grid-cols-2 gap-card xl:grid-cols-3">
				<StatCard
					label="ROM sources"
					value={status.rootsConfigured}
					icon={FolderOpen}
					hint={`on ${status.os}`}
				/>
				<StatCard
					label="In library"
					value={inLibrary}
					icon={Library}
					hint={lastSyncHint(status)}
				/>
				<StatCard
					label="Skipped"
					value={skipped}
					icon={TriangleAlert}
					tone={skipped > 0 ? "warn" : "default"}
					hint={skipped > 0 ? "see Library for reasons" : "nothing skipped"}
				/>
			</div>
			<div className="flex items-center gap-3">
				<SyncButton status={status} />
			</div>
			<Warnings status={status} />
			<CoversNotice />
			<ActivityFeed />
		</div>
	);
};

export const OverviewPage = ({ navigate }: PageProps) => {
	const status = useAtomValue(liveStatusAtom);
	const retry = useAtomRefresh(statusAtom);
	return (
		<Gate result={status} skeleton={<PageSkeleton />} retry={retry}>
			{(s) =>
				s.rootsConfigured === 0 ? (
					<FirstRun navigate={navigate} />
				) : (
					<Dashboard status={s} />
				)
			}
		</Gate>
	);
};
