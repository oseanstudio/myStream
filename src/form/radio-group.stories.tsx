import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { Label } from "./label";
import { RadioGroup, RadioGroupItem } from "./radio-group";

const meta: Meta<typeof RadioGroup> = {
	title: "form/RadioGroup",
	component: RadioGroup,
};

export default meta;

type Story = StoryObj<typeof RadioGroup>;

const Options = ({
	disabled,
	invalid,
}: {
	disabled?: boolean;
	invalid?: boolean;
}) => (
	<>
		{[
			["sepa", "SEPA direct debit"],
			["card", "Credit card"],
			["transfer", "Bank transfer"],
		].map(([value, label]) => (
			<div key={value} className="flex items-center gap-2">
				<RadioGroupItem
					value={value ?? ""}
					id={`pay-${value}-${disabled ? "d" : invalid ? "i" : "n"}`}
					disabled={disabled}
					aria-invalid={invalid}
				/>
				<Label htmlFor={`pay-${value}-${disabled ? "d" : invalid ? "i" : "n"}`}>
					{label}
				</Label>
			</div>
		))}
	</>
);

export const Default: Story = {
	render: () => (
		<RadioGroup defaultValue="card" aria-label="Payment method">
			<Options />
		</RadioGroup>
	),
};

export const Nothing: Story = {
	render: () => (
		<RadioGroup aria-label="Payment method">
			<Options />
		</RadioGroup>
	),
};

export const Disabled: Story = {
	render: () => (
		<RadioGroup defaultValue="card" aria-label="Payment method">
			<Options disabled />
		</RadioGroup>
	),
};

export const Invalid: Story = {
	render: () => (
		<RadioGroup aria-label="Payment method">
			<Options invalid />
		</RadioGroup>
	),
};

export const Controlled: Story = {
	render: () => {
		const [value, setValue] = useState("sepa");
		return (
			<div className="flex flex-col gap-3">
				<RadioGroup
					value={value}
					onValueChange={setValue}
					aria-label="Payment method"
				>
					<Options />
				</RadioGroup>
				<p className="text-muted-foreground text-xs">value = {value}</p>
			</div>
		);
	},
};
