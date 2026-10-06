import type { Meta, StoryObj } from "@storybook/react-vite";
import { fn } from "storybook/test";
import { SettingsPage } from "./settings";

const meta = {
	title: "Pages/Settings",
	component: SettingsPage,
	parameters: {
		docs: {
			description: {
				component:
					"Folder watching and the operator's own emulators. The rest lives in the config file.",
			},
		},
	},
	args: { navigate: fn() },
} satisfies Meta<typeof SettingsPage>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
