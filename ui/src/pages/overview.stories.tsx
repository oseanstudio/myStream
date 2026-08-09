import type { Meta, StoryObj } from "@storybook/react-vite";
import { fn } from "storybook/test";
import { OverviewPage } from "./overview";

const meta = {
	title: "Pages/Overview",
	component: OverviewPage,
	parameters: {
		docs: {
			description: {
				component:
					"The landing page: engine status, the sync trigger, and the activity feed folded client-side from the status frame stream. `navigate` is spied — the empty-state CTAs log to the Actions panel instead of moving.",
			},
		},
	},
	args: { navigate: fn() },
} satisfies Meta<typeof OverviewPage>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
/** Nothing configured yet — the state every fresh install opens in. */
export const FirstRun: Story = { parameters: { scenario: "firstRun" } };
/** A sync pass in flight: the trigger is disabled and the feed is live. */
export const Syncing: Story = { parameters: { scenario: "syncing" } };
/** Report warnings (bad art key, unknown extensions) plus the over-threshold flag. */
export const Errors: Story = { parameters: { scenario: "errors" } };
