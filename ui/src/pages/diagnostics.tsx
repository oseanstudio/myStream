// Diagnostics — the precondition ladder, rendered from the SAME implementation the
// `doctor` CLI command prints. A support thread and this panel must never disagree.
import { useAtomRefresh, useAtomValue } from "@effect/atom-react";
import { Button } from "@unom/ui/button";
import Card from "@unom/ui/card";
import { Skeleton } from "@unom/ui/skeleton";
import type { Precondition } from "@virtualhere/contract";
import { CheckCircle2, RefreshCw, XCircle } from "lucide-react";
import { Gate } from "@/components/gate";
import { diagnosticsAtom } from "@/data/atoms";

const PageSkeleton = () => (
	<div className="space-y-3">
		<Skeleton className="h-16" />
		<Skeleton className="h-16" />
		<Skeleton className="h-16" />
	</div>
);

const Check = ({ check }: { check: Precondition }) => (
	<Card className={`p-4 ${check.ok ? "" : "border-destructive/40"}`}>
		<div className="flex items-start gap-3">
			{check.ok ? (
				<CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" />
			) : (
				<XCircle className="mt-0.5 size-4 shrink-0 text-destructive" />
			)}
			<div className="min-w-0 flex-1">
				<div className="font-medium text-sm">{check.label}</div>
				<div className="mt-0.5 break-words text-muted-foreground text-sm">
					{check.detail}
				</div>
				{check.remedy !== undefined ? (
					<div className="mt-2 rounded-md bg-muted/50 p-3 text-sm leading-relaxed">
						{check.remedy}
					</div>
				) : null}
			</div>
		</div>
	</Card>
);

export const DiagnosticsPage = () => {
	const result = useAtomValue(diagnosticsAtom);
	const refresh = useAtomRefresh(diagnosticsAtom);

	return (
		<div className="space-y-6">
			<div className="flex items-center justify-between">
				<div>
					<h2 className="font-medium text-lg">Setup check</h2>
					<p className="text-muted-foreground text-sm">
						Passthrough has two sides. This walks both and tells you what to
						fix.
					</p>
				</div>
				<Button variant="outline" size="sm" onClick={refresh}>
					<RefreshCw className="size-4" />
					Re-check
				</Button>
			</div>

			<Gate result={result} skeleton={<PageSkeleton />} retry={refresh}>
				{(payload) => {
					const failed = payload.checks.filter((c) => !c.ok).length;
					return (
						<div className="space-y-3">
							<p className="text-muted-foreground text-sm">
								{failed === 0
									? "Everything checks out."
									: `${failed} thing${failed === 1 ? "" : "s"} need attention.`}
							</p>
							{payload.checks.map((c) => (
								<Check key={c.id} check={c} />
							))}
						</div>
					);
				}}
			</Gate>
		</div>
	);
};
