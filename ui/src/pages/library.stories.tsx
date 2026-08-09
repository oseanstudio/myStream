import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent, within } from "storybook/test";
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

/**
 * Opening the editor from a tile — the path that shipped broken.
 *
 * `GameEditor` is declared INSIDE the GameCard, and `DialogContent` imported straight from
 * `@unom/ui/dialog` neither portals nor positions itself, so "Edit" used to expand the editor
 * inline inside the grid cell. The card is also a `motion.div` with `whileHover: scale`, and a
 * transformed ancestor is a containing block for `position: fixed` — so centring alone would
 * not have been enough either; the Portal is what makes it correct.
 *
 * The assertions below are the regression guard: the dialog must escape the grid entirely.
 */
export const EditorOpenFromTile: Story = {
	name: "Editor open (from a tile)",
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		// A named tile rather than "the first one" — the grid order is fixture-stable, but a
		// name says what broke if this ever fails.
		await userEvent.click(
			await canvas.findByRole("button", { name: "Edit Chrono Trigger" }),
		);

		// Portalled out of the story root, so look on the document, not the canvas.
		const dialog = await within(document.body).findByRole("dialog");
		// Deliberately NOT toBeVisible(): the surface fades and zooms in from opacity 0, so
		// that assertion races the entry animation and fails intermittently. Assert instead on
		// exactly the properties that were broken — none of which animate.
		await expect(canvasElement.contains(dialog)).toBe(false);
		await expect(getComputedStyle(dialog).position).toBe("fixed");
		await expect(
			document.querySelector('[data-slot="dialog-overlay"]'),
		).not.toBeNull();
	},
};
