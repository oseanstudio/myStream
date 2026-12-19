import type { Meta, StoryObj } from "@storybook/react-vite";
import { QueryState } from "./index";

const labels = {
	loading: "Loading…",
	failed: "Couldn't load this",
	retry: "Retry",
};
const refusal = (e: unknown) =>
	e instanceof Error && e.name === "Refusal" ? e.message : undefined;
const refused = Object.assign(new Error("You can't see this list"), {
	name: "Refusal",
});

const meta: Meta<typeof QueryState> = {
	title: "query-state/QueryState",
	component: QueryState,
	args: { labels, refusal, refetch: () => {}, children: "Loaded content" },
};

export default meta;

type Story = StoryObj<typeof QueryState>;

export const Loading: Story = { args: { isLoading: true, error: null } };

export const Failed: Story = {
	args: { isLoading: false, error: new Error("socket hang up") },
};

/** A refusal shows the server's sentence and no Retry. */
export const Refused: Story = { args: { isLoading: false, error: refused } };

/** A refusal that may pass on a second try keeps its sentence and gets Retry. */
export const RefusedRetryable: Story = {
	args: {
		isLoading: false,
		error: Object.assign(
			new Error("Die Übersetzungen werden noch vorbereitet"),
			{ name: "Refusal", status: 503 },
		),
		retryable: (e) => (e as { status?: number }).status === 503,
		labels: { ...labels, retry: "Erneut versuchen" },
	},
};

/** The spinner fades in after 300 ms, so a quick answer never flashes it. */
export const LoadingDelayed: Story = {
	args: { isLoading: true, error: null, delayMs: 300 },
};

export const Loaded: Story = { args: { isLoading: false, error: null } };
