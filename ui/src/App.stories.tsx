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
					"The whole plugin as the console embeds it: the kit router inside the shared PluginShell chrome. This is the only story where navigation, the nav rail and the standalone header are real — use the viewport toolbar here to see what the console's narrow pane does to every page at once.",
			},
		},
	},
} satisfies Meta<typeof App>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const FirstRun: Story = { parameters: { scenario: "firstRun" } };
export const Syncing: Story = { parameters: { scenario: "syncing" } };
export const Errors: Story = { parameters: { scenario: "errors" } };
