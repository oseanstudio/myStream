import type { Meta, StoryObj } from "@storybook/react-vite";
import { App } from "./App";

const meta = {
	title: "Shell/App",
	component: App,
	parameters: {
		layout: "fullscreen",
		docs: {
			description: {
				component:
					"The whole plugin as the console embeds it: its router inside the shared PluginShell chrome. The only story where navigation and the standalone header are real; the viewport toolbar shows the console's narrow pane.",
			},
		},
	},
} satisfies Meta<typeof App>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const FirstRun: Story = { parameters: { scenario: "firstRun" } };
export const SaveConflict: Story = { parameters: { scenario: "conflict" } };
export const ServerAway: Story = { parameters: { scenario: "serverAway" } };
