// The one loading/error convention for every subscription on every page: the kit's
// ResultGate wired to this plugin's skeleton + error visuals. Pages pass their own
// colocated PageSkeleton; failures render a retryable error EmptyState — except the
// "exporter hasn't written anything yet" case, which pages can answer with onboarding
// via the `unavailable` slot.

import { ResultGate } from "@punktfunk/plugin-kit/react";
import { Button } from "@unom/ui/button";
import { EmptyState } from "@unom/ui/empty-state";
import type { AsyncResult } from "effect/unstable/reactivity";
import { TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";
import { errorText, isExportUnavailable } from "@/lib/errors";

export type GateProps<A, E> = {
	readonly result: AsyncResult.AsyncResult<A, E>;
	/** The page's colocated skeleton, shown while the first value loads. */
	readonly skeleton: ReactNode;
	/** Usually `useAtomRefresh(theAtom)`. */
	readonly retry?: () => void;
	/** Rendered instead of the error box when the exporter has produced nothing yet. */
	readonly unavailable?: ReactNode;
	readonly children: (value: A) => ReactNode;
};

export const Gate = <A, E>(props: GateProps<A, E>): ReactNode => (
	<ResultGate
		result={props.result}
		waiting={props.skeleton}
		retry={props.retry}
		failure={(error, retry) =>
			props.unavailable !== undefined && isExportUnavailable(error) ? (
				props.unavailable
			) : (
				<EmptyState
					variant="error"
					icon={TriangleAlert}
					title="Something went wrong"
					description={errorText(error)}
					action={
						retry === undefined ? undefined : (
							<Button variant="outline" onClick={retry}>
								Try again
							</Button>
						)
					}
				/>
			)
		}
	>
		{props.children}
	</ResultGate>
);
