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

export const Loaded: Story = { args: { isLoading: false, error: null } };
