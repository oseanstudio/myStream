import type { Meta, StoryObj } from "@storybook/react-vite";
import { fn } from "storybook/test";
import { SourcesPage } from "./sources";

const meta = {
	title: "Pages/Sources",
	component: SourcesPage,
	parameters: {
		docs: {
			description: {
				component:
					"Each folder and RomM server. Connecting a server starts the device sign-in; the mock approves it after six seconds.",
			},
		},
	},
	args: { navigate: fn() },
} satisfies Meta<typeof SourcesPage>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Healthy: Story = {};
export const FirstRun: Story = { parameters: { scenario: "firstRun" } };
export const ServerAway: Story = { parameters: { scenario: "serverAway" } };
export const Collections: Story = { parameters: { scenario: "collections" } };
