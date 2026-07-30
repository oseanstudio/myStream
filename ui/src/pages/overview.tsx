// Overview — what is held right now, and whether the link to VirtualHere is healthy.
// Prefers the SSE frame over the fetched snapshot so a bind appears the instant it happens.
import { useAtomRefresh, useAtomSet, useAtomValue } from "@effect/atom-react";
import { Badge } from "@unom/ui/badge";
import { Button } from "@unom/ui/button";
import Card from "@unom/ui/card";
import { EmptyState } from "@unom/ui/empty-state";
import { Skeleton } from "@unom/ui/skeleton";
import { Spinner } from "@unom/ui/spinner";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@unom/ui/table";
import { toast } from "@unom/ui/toast";
import type { Held, PluginStatus } from "@virtualhere/contract";
import { Cause, Exit } from "effect";
import { AsyncResult } from "effect/unstable/reactivity";
import { PlugZap, Usb } from "lucide-react";
import { Gate } from "@/components/gate";
import {
	BINDING_KEYS,
	releaseBinding,
	statusAtom,
	statusStreamAtom,
} from "@/data/atoms";
import { errorText } from "@/lib/errors";
import type { PageProps } from "@/routes";

const PageSkeleton = () => (
	<div className="space-y-6">
		<div className="grid grid-cols-1 gap-card sm:grid-cols-3">
			<Skeleton className="h-24" />
			<Skeleton className="h-24" />
			<Skeleton className="h-24" />
		</div>
		<Skeleton className="h-40" />
	</div>
);

const held = (ms: number): string => {
	const s = Math.max(0, Math.round((Date.now() - ms) / 1000));
	if (s < 60) return `${s}s`;
	if (s < 3600) return `${Math.round(s / 60)} min`;
	return `${Math.round(s / 3600)} h`;
};

const Stat = ({
	label,
	value,
	hint,
}: {
	label: string;
	value: React.ReactNode;
	hint?: string;
}) => (
	<Card className="p-5">
		<div className="text-muted-foreground text-xs uppercase tracking-wide">
			{label}
		</div>
		<div className="mt-2 font-medium text-lg">{value}</div>
		{hint !== undefined ? (
			<div className="mt-1 text-muted-foreground text-xs">{hint}</div>
		) : null}
	</Card>
);

const HeldTable = ({ rows }: { rows: readonly Held[] }) => {
	const releaseResult = useAtomValue(releaseBinding);
	const release = useAtomSet(releaseBinding, { mode: "promiseExit" });
	const pending = AsyncResult.isWaiting(releaseResult);

	const onRelease = (ruleId: string) => {
		void release({
			payload: { ruleId },
			reactivityKeys: [...BINDING_KEYS],
		}).then((exit) => {
			if (Exit.isSuccess(exit)) toast.success(exit.value.detail);
			else
				toast.error("Release failed", {
					description: errorText(Cause.squash(exit.cause)),
				});
		});
	};

	return (
		<Table>
			<TableHeader>
				<TableRow>
					<TableHead>Device</TableHead>
					<TableHead>Address</TableHead>
					<TableHead>Held for</TableHead>
					<TableHead>Owner</TableHead>
					<TableHead />
				</TableRow>
			</TableHeader>
			<TableBody>
				{rows.map((h) => (
					<TableRow key={h.ruleId}>
						<TableCell className="font-medium">
							{h.deviceName ?? h.ruleId}
						</TableCell>
						<TableCell className="font-mono text-muted-foreground text-xs">
							{h.address}
						</TableCell>
						<TableCell>{held(h.boundAtMs)}</TableCell>
						<TableCell className="text-muted-foreground text-sm">
							{h.owner.client}{" "}
							<span className="text-xs">via {h.owner.trigger}</span>
						</TableCell>
						<TableCell className="text-right">
							<Button
								variant="outline"
								size="sm"
								disabled={pending}
								onClick={() => onRelease(h.ruleId)}
							>
								{pending ? <Spinner className="size-3" /> : null}
								Hand back
							</Button>
						</TableCell>
					</TableRow>
				))}
			</TableBody>
		</Table>
	);
};

const Body = ({ status, navigate }: { status: PluginStatus } & PageProps) => (
	<div className="space-y-6">
		<div className="grid grid-cols-1 gap-card sm:grid-cols-3">
			<Stat
				label="VirtualHere client"
				value={
					status.client.ok ? (
						<Badge variant="success" dot>
							Connected
						</Badge>
					) : (
						<Badge variant="error" dot>
							Unreachable
						</Badge>
					)
				}
				hint={status.client.ok ? undefined : status.client.lastError}
			/>
			<Stat
				label="Passes through"
				value={
					status.bindOn === "stream"
						? "While streaming"
						: status.bindOn === "session"
							? "For the session"
							: "While connected"
				}
				hint={`${status.enabledRules} enabled rule${status.enabledRules === 1 ? "" : "s"}`}
			/>
			<Stat
				label="Transport"
				value={status.transport === "pipe" ? "Named pipe" : "Client CLI"}
				hint={status.platform}
			/>
		</div>

		<Card className="p-0">
			{status.held.length === 0 ? (
				<EmptyState
					icon={Usb}
					title="Nothing handed over right now"
					description={
						status.enabledRules === 0
							? "No rules are configured yet, so no device will ever be passed through. Add one to get started."
							: "The couch keeps its device until a session starts. This fills in automatically when one does."
					}
					action={
						status.enabledRules === 0 ? (
							<Button onClick={() => navigate("devices")}>
								Browse devices
							</Button>
						) : undefined
					}
					className="py-14"
				/>
			) : (
				<HeldTable rows={status.held} />
			)}
		</Card>
	</div>
);

export const OverviewPage = ({ navigate }: PageProps) => {
	const fetched = useAtomValue(statusAtom);
	const live = useAtomValue(statusStreamAtom);
	const refresh = useAtomRefresh(statusAtom);

	// The SSE frame is fresher than the fetched snapshot whenever it exists; the fetch is
	// what makes the panel render at all before the first frame arrives.
	if (live !== undefined) return <Body status={live} navigate={navigate} />;

	return (
		<Gate result={fetched} skeleton={<PageSkeleton />} retry={refresh}>
			{(status) => <Body status={status} navigate={navigate} />}
		</Gate>
	);
};

export const OverviewIcon = PlugZap;
