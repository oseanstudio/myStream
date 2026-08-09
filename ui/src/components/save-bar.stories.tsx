import type { Meta, StoryObj } from "@storybook/react-vite";
import { fn } from "storybook/test";
import { SaveBar } from "./save-bar";

// The bar is `sticky bottom-4`, so it only reads correctly with something to stick to —
// the filler below stands in for the page it normally trails.
const Filler = () => (
	<div className="space-y-3">
		{Array.from({ length: 12 }, (_, i) => (
			<div
				key={i}
				className="h-14 rounded-card border border-border bg-card/40"
			/>
		))}
	</div>
);

const meta = {
	title: "Components/SaveBar",
	component: SaveBar,
	parameters: {
		layout: "fullscreen",
		docs: {
			description: {
				component:
					"The sticky save bar every draft-editing page shares (Sources, Emulators, Settings). It slides up on the first dirty edit and is the only affordance for committing a draft — so the entry animation and the disabled/saving state are load-bearing, not decoration.",
			},
		},
	},
	args: { onSave: fn(), onDiscard: fn() },
	decorators: [
		(Story) => (
			<div className="mx-auto max-w-3xl p-6">
				<Filler />
				<Story />
			</div>
		),
	],
} satisfies Meta<typeof SaveBar>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Draft matches saved config — the bar is absent entirely (not hidden, unmounted). */
export const Clean: Story = { args: { dirty: false, saving: false } };

export const Dirty: Story = { args: { dirty: true, saving: false } };

/** Mid-save: both buttons disabled, spinner in the primary. */
export const Saving: Story = { args: { dirty: true, saving: true } };
