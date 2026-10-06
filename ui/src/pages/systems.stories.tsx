import type { Meta, StoryObj } from "@storybook/react-vite";
import { fn } from "storybook/test";
import { SystemsPage } from "./systems";

const meta = {
	title: "Pages/Systems",
	component: SystemsPage,
	parameters: {
		docs: {
			description: {
				component:
					"One row per system that has games: its emulator and what makes it ready. Open a row for the choice, the install ask and the firmware.",
			},
		},
	},
	args: { navigate: fn() },
} satisfies Meta<typeof SystemsPage>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Healthy: Story = {};
export const MissingFirmware: Story = { parameters: { scenario: "firmware" } };
export const Empty: Story = { parameters: { scenario: "firstRun" } };
