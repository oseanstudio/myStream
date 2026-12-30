import type { Meta, StoryObj } from "@storybook/react-vite";
import { fn } from "storybook/test";
import { GamesPage } from "./games";

const meta = {
	title: "Pages/Games",
	component: GamesPage,
	parameters: {
		docs: {
			description: {
				component:
					"Every title from the last scan. A game that can't play yet is a card with its reason. `navigate` is spied.",
			},
		},
	},
	args: { navigate: fn() },
} satisfies Meta<typeof GamesPage>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Healthy: Story = {};
export const Empty: Story = { parameters: { scenario: "firstRun" } };
export const Downloading: Story = { parameters: { scenario: "downloading" } };
export const SaveConflict: Story = { parameters: { scenario: "conflict" } };
/** More titles than the entry limit: how many are left out stands above the grid. */
export const OverLimit: Story = { parameters: { scenario: "overLimit" } };
