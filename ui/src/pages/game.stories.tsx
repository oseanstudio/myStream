import type { Meta, StoryObj } from "@storybook/react-vite";
import { fn } from "storybook/test";
import { GamePage } from "./game";

const meta = {
	title: "Pages/Game",
	component: GamePage,
	parameters: {
		docs: {
			description: {
				component:
					"One game: its files, its saves and a conflict to settle, and the emulator that plays it.",
			},
		},
	},
	args: { navigate: fn(), id: "romm/romm.lan/101" },
} satisfies Meta<typeof GamePage>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Gran Turismo 4 on the server, its memory card synced. */
export const Synced: Story = {};
export const SaveConflict: Story = { parameters: { scenario: "conflict" } };
/** A Switch game with its update and DLC. */
export const WithAddons: Story = { args: { id: "romm/romm.lan/106" } };
/** A folder game whose system has no emulator here. */
export const Skipped: Story = { args: { id: "nds/Professor Layton" } };
export const Gone: Story = { args: { id: "nothing" } };
