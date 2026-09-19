import type { Meta, StoryObj } from "@storybook/react-vite";
import { fn } from "storybook/test";
import { EmulatorsPage } from "./emulators";

const meta = {
	title: "Pages/Emulators",
	component: EmulatorsPage,
	parameters: {
		docs: {
			description: {
				component:
					"The detected-emulator roster plus a per-platform launch override row for every platform. The roster lists emulators that were NOT found as well — a platform whose default emulator is missing is the single most common reason a library looks fine and launches nothing.",
			},
		},
	},
	args: { navigate: fn() },
} satisfies Meta<typeof EmulatorsPage>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
/** Nothing detected yet — every roster row reads "not found". */
export const FirstRun: Story = { parameters: { scenario: "firstRun" } };
/**
 * Re-detect fails (DetectFailed 500) — surfaces as a toast, roster keeps its last state. Also
 * carries an unreadable emulator, so the permission card and its request button are visible here.
 */
export const DetectFails: Story = { parameters: { scenario: "errors" } };
