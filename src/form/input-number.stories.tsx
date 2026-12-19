import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { InputNumber } from "./input-number";

const meta: Meta<typeof InputNumber> = {
	title: "form/InputNumber",
	component: InputNumber,
};

export default meta;

type Story = StoryObj<typeof InputNumber>;

const Host = ({
	initial = 2000,
	...rest
}: {
	initial?: number;
	min?: number;
	max?: number;
	step?: number | string;
	disabled?: boolean;
}) => {
	const [value, setValue] = useState(initial);
	return (
		<div className="w-56 space-y-2">
			<InputNumber
				value={value}
				onChange={setValue}
				aria-label="Number"
				{...rest}
			/>
			<p className="text-muted-foreground text-xs">value = {value}</p>
		</div>
	);
};

/**
 * Hover the field: the browser's spinner arrows appear on the right.
 *
 * They are drawn by the UA, not by us, so an input that declares no `color-scheme` gets light-UI
 * arrows — near-black on a dark field, which reads as no arrows at all.
 *
 * ⚠ This Storybook cannot show that failure: `src/styles/theme.css` has no dark palette, so every
 * story here renders light. The bug was found in a consumer (the Punktfunk console theme) and has
 * to be re-checked there. Same blind spot hid the Select's foreground-coloured border and ring.
 */
export const Default: Story = { render: () => <Host /> };

export const WithBounds: Story = {
	render: () => <Host initial={5} min={0} max={10} />,
};

/** Commits WHILE TYPING, so out-of-range keystrokes are rejected rather than clamped later. */
export const Clamping: Story = {
	render: () => <Host initial={50} min={0} max={100} step={5} />,
};

export const Disabled: Story = { render: () => <Host disabled /> };

/** Opt-in `size="sm"`, as on `InputText`. */
export const Small: Story = {
	render: () => {
		const [value, setValue] = useState(12);
		return (
			<div className="flex w-72 items-center gap-2">
				<InputNumber
					value={value}
					onChange={setValue}
					size="sm"
					aria-label="Small"
				/>
				<InputNumber value={value} onChange={setValue} aria-label="Default" />
			</div>
		);
	},
};
