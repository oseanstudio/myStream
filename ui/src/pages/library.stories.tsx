import type { Meta, StoryObj } from "@storybook/react-vite";
import { fn } from "storybook/test";
import { LibraryPage } from "./library";

const meta = {
	title: "Pages/Library",
	component: LibraryPage,
	parameters: {
		docs: {
			description: {
				component:
					"The scan preview — the dry-run desired state, not what the host currently holds. Cover art, the include switch (saves immediately, no draft), the per-game editor, and the collapsed Skipped/Excluded report. This is the densest page in the plugin and the one most worth resizing via the viewport toolbar.",
			},
		},
	},
	args: { navigate: fn() },
} satisfies Meta<typeof LibraryPage>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
/** No sources configured — the grid gives way to an EmptyState pointing at Sources. */
export const FirstRun: Story = { parameters: { scenario: "firstRun" } };
/** The preview endpoint fails (ScanFailed 500) — exercises the error gate. */
export const Errors: Story = { parameters: { scenario: "errors" } };
