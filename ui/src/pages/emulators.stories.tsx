import type { Meta, StoryObj } from "@storybook/react-vite";
import { EmulatorsPage } from "./emulators";

const meta = {
	title: "Pages/Emulators",
	component: EmulatorsPage,
	args: { navigate: () => {} },
} satisfies Meta<typeof EmulatorsPage>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const FirstRun: Story = { parameters: { scenario: "firstRun" } };
