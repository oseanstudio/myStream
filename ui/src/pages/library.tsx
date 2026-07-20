// Library — subscribes previewAtom (the dry-run desired state) + configAtom (for the
// include toggles); mutates saveConfig directly (no draft — a toggle saves immediately).

import { useAtomRefresh, useAtomSet, useAtomValue } from "@effect/atom-react";
import type {
	PreviewResult,
	RawConfig,
	SyncReport,
} from "@rom-manager/contract";
import { Badge } from "@unom/ui/badge";
import { Button } from "@unom/ui/button";
import Card from "@unom/ui/card";
import { EmptyState } from "@unom/ui/empty-state";
import { Switch } from "@unom/ui/form/switch";
import { Skeleton } from "@unom/ui/skeleton";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@unom/ui/table";
import { toast } from "@unom/ui/toast";
import { Cause, Exit } from "effect";
import { AsyncResult } from "effect/unstable/reactivity";
import { Gamepad2, Library as LibraryIcon } from "lucide-react";
import { motion } from "motion/react";
import { useCallback, useState } from "react";
import { Gate } from "@/components/gate";
import {
	configAtom,
	previewAtom,
	SAVE_CONFIG_KEYS,
	saveConfig,
} from "@/data/atoms";
import { errorText } from "@/lib/errors";
import type { PageProps } from "@/routes";

type Entry = PreviewResult["entries"][number];

const PageSkeleton = () => (
	<div className="grid grid-cols-2 gap-card md:grid-cols-3 xl:grid-cols-4">
		{Array.from({ length: 8 }, (_, i) => (
			<Skeleton key={i} className="aspect-[2/3] w-full rounded-card" />
		))}
	</div>
);

/** Toggle helper: rewrites gameOverrides on the CURRENT raw config and saves. */
const useSetIncluded = () => {
	const config = useAtomValue(configAtom);
	const write = useAtomSet(saveConfig, { mode: "promiseExit" });
	return useCallback(
		(externalId: string, included: boolean) => {
			if (!AsyncResult.isSuccess(config)) return;
			const raw = config.value.raw as RawConfig;
			const overrides = { ...(raw.gameOverrides ?? {}) };
			// `exclude` is an optionalKey — the key must be OMITTED, never set undefined.
			const { exclude: _drop, ...rest } = overrides[externalId] ?? {};
			if (included) {
				if (Object.keys(rest).length === 0) delete overrides[externalId];
				else overrides[externalId] = rest;
			} else {
				overrides[externalId] = { ...rest, exclude: true };
			}
			void write({
				payload: { ...raw, gameOverrides: overrides },
				reactivityKeys: [...SAVE_CONFIG_KEYS],
			}).then((exit) => {
				if (!Exit.isSuccess(exit)) {
					toast.error("Couldn't update the game", {
						description: errorText(Cause.squash(exit.cause)),
					});
				}
			});
		},
		[config, write],
	);
};

const GameCard = ({
	entry,
	index,
	onToggle,
}: {
	entry: Entry;
	index: number;
	onToggle: (externalId: string, included: boolean) => void;
}) => {
	const [imgState, setImgState] = useState<"loading" | "ok" | "error">(
		"loading",
	);
	const platform = entry.external_id.split("/")[0] ?? "unknown";
	const portrait = entry.art?.portrait ?? undefined;
	return (
		<motion.div
			initial={{ opacity: 0, y: 12 }}
			whileInView={{ opacity: 1, y: 0 }}
			viewport={{ once: true, margin: "-40px" }}
			whileHover={{ scale: 1.02 }}
			transition={{
				duration: 0.4,
				ease: [0.165, 0.84, 0.44, 1],
				delay: Math.min(index, 24) * 0.04,
			}}
		>
			<Card
				padding={false}
				className="overflow-hidden ring-0 transition-shadow duration-300 hover:ring-2 hover:ring-accent/40"
			>
				<div className="relative aspect-[2/3] w-full overflow-hidden bg-gradient-to-br from-secondary to-muted">
					{portrait !== undefined && imgState !== "error" ? (
						<>
							{imgState === "loading" ? (
								<Skeleton className="absolute inset-0 rounded-none" />
							) : null}
							<img
								src={portrait}
								alt={entry.title}
								loading="lazy"
								onLoad={() => setImgState("ok")}
								onError={() => setImgState("error")}
								className="h-full w-full object-cover"
							/>
						</>
					) : (
						<div className="flex h-full items-center justify-center">
							<Gamepad2 className="size-8 text-muted-foreground/50" />
						</div>
					)}
				</div>
				<div className="space-y-2 p-3">
					<div className="flex items-start justify-between gap-2">
						<p className="line-clamp-2 text-sm font-medium leading-tight">
							{entry.title}
						</p>
						<Switch
							checked
							onCheckedChange={() => onToggle(entry.external_id, false)}
							aria-label={`Include ${entry.title}`}
						/>
					</div>
					<Badge variant="outline" size="sm">
						{platform}
					</Badge>
					{entry.launch != null ? (
						<p
							title={entry.launch.value}
							className="line-clamp-1 font-mono text-xs text-muted-foreground"
						>
							{entry.launch.value}
						</p>
					) : null}
				</div>
			</Card>
		</motion.div>
	);
};

const SkippedCard = ({
	report,
	onToggle,
}: {
	report: SyncReport;
	onToggle: (externalId: string, included: boolean) => void;
}) => {
	const [open, setOpen] = useState(false);
	const total = report.skipped.length + report.excluded.length;
	if (total === 0) return null;
	return (
		<Card padding={false} className="overflow-hidden">
			<button
				type="button"
				onClick={() => setOpen((o) => !o)}
				className="flex w-full items-center justify-between px-5 py-4 text-left text-sm font-medium hover:bg-secondary/40"
			>
				<span>Skipped ({total})</span>
				<span className="text-muted-foreground">{open ? "Hide" : "Show"}</span>
			</button>
			{open ? (
				<div className="space-y-5 px-5 pb-5">
					{report.skipped.length > 0 ? (
						<Table>
							<TableHeader>
								<TableRow>
									<TableHead>Title</TableHead>
									<TableHead>Reason</TableHead>
								</TableRow>
							</TableHeader>
							<TableBody>
								{report.skipped.map((skip) => (
									<TableRow key={skip.external_id}>
										<TableCell>{skip.title}</TableCell>
										<TableCell className="text-muted-foreground">
											{skip.reason}
										</TableCell>
									</TableRow>
								))}
							</TableBody>
						</Table>
					) : null}
					{report.excluded.length > 0 ? (
						<div className="space-y-2">
							<p className="text-sm font-medium text-muted-foreground">
								Excluded by you
							</p>
							{report.excluded.map((excluded) => (
								<div
									key={excluded.external_id}
									className="flex items-center justify-between gap-3 text-sm"
								>
									<span className="truncate">{excluded.title}</span>
									<Button
										variant="outline"
										size="sm"
										onClick={() => onToggle(excluded.external_id, true)}
									>
										Re-include
									</Button>
								</div>
							))}
						</div>
					) : null}
				</div>
			) : null}
		</Card>
	);
};

const LibraryContent = ({ preview }: { preview: PreviewResult }) => {
	const setIncluded = useSetIncluded();
	if (preview.entries.length === 0 && preview.report.excluded.length === 0) {
		return (
			<EmptyState
				icon={LibraryIcon}
				title="Nothing to show yet"
				description="Add a ROM folder under Sources and the scan preview appears here."
			/>
		);
	}
	return (
		<div className="space-y-6">
			<div className="@container">
				<div className="grid grid-cols-2 gap-card @lg:grid-cols-3 @2xl:grid-cols-4 @4xl:grid-cols-5">
					{preview.entries.map((entry, index) => (
						<GameCard
							key={entry.external_id}
							entry={entry}
							index={index}
							onToggle={setIncluded}
						/>
					))}
				</div>
			</div>
			<SkippedCard report={preview.report} onToggle={setIncluded} />
		</div>
	);
};

export const LibraryPage = (_: PageProps) => {
	const preview = useAtomValue(previewAtom);
	const retry = useAtomRefresh(previewAtom);
	return (
		<Gate result={preview} skeleton={<PageSkeleton />} retry={retry}>
			{(p) => <LibraryContent preview={p} />}
		</Gate>
	);
};
