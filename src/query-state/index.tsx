import { cn } from "@unom/ui/lib/utils";
import { Spinner } from "@unom/ui/spinner";
import type { ReactNode } from "react";
import { Button } from "../button";

export type QueryStateLabels = {
	/** Beside the spinner, e.g. "Loading…". */
	loading: string;
	/** A failure that is not a refusal. */
	failed: string;
	retry: string;
};

/**
 * Loading and failure for a query-backed block; `children` render once it has loaded.
 * A refusal shows the server's sentence and no Retry (it answers the same again), unless
 * `retryable` says this one may pass; any other failure shows `labels.failed` and Retry when
 * `refetch` is given.
 */
export function QueryState({
	isLoading,
	error,
	refetch,
	refusal,
	retryable,
	delayMs = 0,
	labels,
	children,
}: {
	isLoading: boolean;
	error: unknown;
	refetch?: () => void;
	/** The server's sentence for an error it refused; `undefined` for any other failure. */
	refusal?: (error: unknown) => string | undefined;
	/** A refusal that may pass on a second try ("not ready yet"): its sentence, with Retry. */
	retryable?: (error: unknown) => boolean;
	/** The spinner fades in after this long, so an answer that comes sooner never flashes it. */
	delayMs?: number;
	labels: QueryStateLabels;
	children: ReactNode;
}) {
	if (isLoading) {
		return (
			<div
				role="status"
				className={cn(
					"flex min-h-40 flex-col items-center justify-center gap-3 text-sm text-muted-foreground",
					delayMs > 0 && "animate-in fade-in fill-mode-both duration-300",
				)}
				style={delayMs > 0 ? { animationDelay: `${delayMs}ms` } : undefined}
			>
				<Spinner className="size-8" aria-label={labels.loading} aria-hidden />
				{labels.loading}
			</div>
		);
	}
	if (error) {
		const refused = refusal?.(error);
		const retry = refused === undefined || retryable?.(error) === true;
		return (
			<div
				role="alert"
				className="rounded-lg border border-destructive/40 bg-destructive/5 p-4 text-sm"
			>
				<p className="font-medium text-destructive">
					{refused ?? labels.failed}
				</p>
				{refetch && retry && (
					<Button
						variant="outline"
						size="sm"
						className="mt-3"
						onClick={() => refetch()}
					>
						{labels.retry}
					</Button>
				)}
			</div>
		);
	}
	return <>{children}</>;
}
