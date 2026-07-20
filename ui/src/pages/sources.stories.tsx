import type { Meta, StoryObj } from "@storybook/react-vite";
import { SourcesPage } from "./sources";

const meta = {
	title: "Pages/Sources",
	component: SourcesPage,
	args: { navigate: () => {} },
} satisfies Meta<typeof SourcesPage>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const FirstRun: Story = { parameters: { scenario: "firstRun" } };
