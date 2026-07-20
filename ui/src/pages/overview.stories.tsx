import type { Meta, StoryObj } from "@storybook/react-vite";
import { OverviewPage } from "./overview";

const meta = {
	title: "Pages/Overview",
	component: OverviewPage,
	args: { navigate: () => {} },
} satisfies Meta<typeof OverviewPage>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const FirstRun: Story = { parameters: { scenario: "firstRun" } };
export const Syncing: Story = { parameters: { scenario: "syncing" } };
export const Errors: Story = { parameters: { scenario: "errors" } };
