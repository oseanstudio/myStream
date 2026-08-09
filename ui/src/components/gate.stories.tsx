import type { Meta, StoryObj } from "@storybook/react-vite";
import Card from "@unom/ui/card";
import { Skeleton } from "@unom/ui/skeleton";
import { AsyncResult } from "effect/unstable/reactivity";
import { fn } from "storybook/test";
import { Gate, type GateProps } from "./gate";

type Value = ReadonlyArray<string>;
/** Shaped like the contract's tagged API errors, which is what `errorText` reads. */
type Failure = { readonly _tag: "ScanFailed"; readonly message: string };

const SKELETON = (
	<div className="space-y-3">
		<Skeleton className="h-24" />
		<Skeleton className="h-24" />
	</div>
);

const CONTENT = (value: Value) => (
	<div className="space-y-3">
		{value.map((line) => (
			<Card key={line}>{line}</Card>
		))}
	</div>
);

const LOADED: Value = [
	"/roms/snes — 5 titles",
	"/roms/n64 — 4 titles",
	"/roms/ps1 — 4 titles",
];

const meta = {
	title: "Components/Gate",
	component: Gate,
	parameters: {
		docs: {
			description: {
				component:
					"The one loading/error convention for every subscription on every page. Every page hands it a colocated skeleton; failures become a retryable error EmptyState. Changing this component restyles loading and failure across the whole plugin at once — which is exactly why it is worth looking at in isolation.",
			},
		},
	},
	args: { skeleton: SKELETON, children: CONTENT, retry: fn() },
} satisfies Meta<GateProps<Value, Failure>>;

export default meta;
type Story = StoryObj<typeof meta>;

/** First load — no value yet, so the page's own skeleton is what the operator sees. */
export const Waiting: Story = {
	args: { result: AsyncResult.initial<Value, Failure>(true) },
};

export const Success: Story = {
	args: { result: AsyncResult.success<Value, Failure>(LOADED) },
};

/** A typed API failure. `errorText` unwraps the tag into the sentence shown here. */
export const Failure: Story = {
	args: {
		result: AsyncResult.fail<Failure, Value>({
			_tag: "ScanFailed",
			message: "scan failed: /roms/n64: permission denied",
		}),
	},
};

/** Same failure with no `retry` — the EmptyState drops its action rather than dead-ending. */
export const FailureWithoutRetry: Story = {
	args: {
		retry: undefined,
		result: AsyncResult.fail<Failure, Value>({
			_tag: "ScanFailed",
			message: "scan failed: /roms/n64: permission denied",
		}),
	},
};

/**
 * A refresh over a value already on screen. The gate keeps rendering the previous
 * content — the page must not flash back to skeletons on every invalidation.
 */
export const RefreshingOverContent: Story = {
	args: {
		result: AsyncResult.waiting(AsyncResult.success<Value, Failure>(LOADED)),
	},
};
