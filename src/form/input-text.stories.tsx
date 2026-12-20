import type { Meta, StoryObj } from "@storybook/react-vite";
import { Button } from "@/button";
import { InputText } from "./input-text";

const meta: Meta<typeof InputText> = {
	title: "form/InputText",
	component: InputText,
	args: { placeholder: "/roms/snes" },
};

export default meta;

type Story = StoryObj<typeof InputText>;

export const Default: Story = {};

export const WithValue: Story = { args: { defaultValue: "/roms/n64" } };

export const Disabled: Story = { args: { disabled: true } };

export const Invalid: Story = {
	args: { "aria-invalid": true, defaultValue: "not a path" },
};

/**
 * The reference row for control heights.
 *
 * `InputText` is `h-input-height`, and `Button` has a `size="input"` variant that matches it —
 * that variant exists precisely so a button beside a field lines up. The default button size is
 * `h-9` and will NOT line up, which is the mismatch this story makes obvious.
 */
export const WithAButton: Story = {
	render: (args) => (
		<div className="w-full max-w-xl space-y-3">
			<div className="flex items-center gap-2">
				<InputText {...args} aria-label="Matching" />
				<Button size="input">Correct — size="input"</Button>
			</div>
			<div className="flex items-center gap-2">
				<InputText {...args} aria-label="Mismatched" />
				<Button>Wrong — default size</Button>
			</div>
		</div>
	),
};

/** Opt-in `size="sm"`: 2.25rem and `text-sm`, for dense forms and table cells. The default is untouched. */
export const Small: Story = {
	render: (args) => (
		<div className="flex w-full max-w-xl items-center gap-2">
			<InputText {...args} size="sm" aria-label="Small" />
			<InputText {...args} aria-label="Default" />
			<Button size="sm">Add</Button>
		</div>
	),
};
