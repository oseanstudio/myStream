import type { Meta, StoryObj } from "@storybook/react-vite";
import { fn } from "storybook/test";
import { GameEditor } from "./game-editor";

// `onOpenChange` is a spy rather than real state so the dialog stays open for the
// canvas, the docs page and the screenshot pass. Interact freely — it will not close.
const meta = {
	title: "Components/GameEditor",
	component: GameEditor,
	parameters: {
		layout: "fullscreen",
		docs: {
			description: {
				component:
					"The per-game override editor: correct the title a ROM is published under. Covers are chosen in the punktfunk console.",
			},
		},
	},
	args: {
		externalId: "ps1/Vagrant Story (USA).chd",
		title: "Vagrant Story",
		override: undefined,
		open: true,
		onOpenChange: fn(),
	},
} satisfies Meta<typeof GameEditor>;

export default meta;
type Story = StoryObj<typeof meta>;

/** A game nobody has touched: an empty title field. */
export const Default: Story = {};

/** A corrected display title. */
export const WithTitleOverride: Story = {
	args: {
		externalId: "ps1/ZOE2 (USA).chd",
		title: "Zone of the Enders: The 2nd Runner",
		override: { title: "Zone of the Enders: The 2nd Runner" },
	},
};
