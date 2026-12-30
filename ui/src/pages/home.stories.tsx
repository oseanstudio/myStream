import type { Meta, StoryObj } from "@storybook/react-vite";
import { fn } from "storybook/test";
import { HomePage } from "./home";

const meta = {
	title: "Pages/Home",
	component: HomePage,
	parameters: {
		docs: {
			description: {
				component:
					"What needs the person, a card per source, and the kept activity log. While no source exists it is the setup. `navigate` is spied.",
			},
		},
	},
	args: { navigate: fn() },
} satisfies Meta<typeof HomePage>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Healthy: Story = {};
export const FirstRun: Story = { parameters: { scenario: "firstRun" } };
/** The server is away: its card says so and keeps its last list. */
export const ServerAway: Story = { parameters: { scenario: "serverAway" } };
export const SaveConflict: Story = { parameters: { scenario: "conflict" } };
export const MissingFirmware: Story = { parameters: { scenario: "firmware" } };
/** Titles cut at the entry limit, and a sync the host turned down. */
export const OverLimit: Story = { parameters: { scenario: "overLimit" } };
