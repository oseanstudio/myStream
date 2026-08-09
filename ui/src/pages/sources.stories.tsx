import type { Meta, StoryObj } from "@storybook/react-vite";
import { fn } from "storybook/test";
import { SourcesPage } from "./sources";

const meta = {
	title: "Pages/Sources",
	component: SourcesPage,
	parameters: {
		docs: {
			description: {
				component:
					"ROM roots: a directory, the platform it holds, and per-root excludes. Edits go through the shared config draft, so nothing is written until the SaveBar is used.",
			},
		},
	},
	args: { navigate: fn() },
} satisfies Meta<typeof SourcesPage>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
/** No roots yet — the add-first-source path. */
export const FirstRun: Story = { parameters: { scenario: "firstRun" } };
/** Saving is rejected with ConfigInvalid; the draft stays dirty and a toast explains. */
export const SaveRejected: Story = { parameters: { scenario: "errors" } };
