import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { Switch } from "./switch";

const meta: Meta<typeof Switch> = {
	title: "form/Switch",
	component: Switch,
	argTypes: {
		disabled: { control: "boolean" },
		defaultChecked: { control: "boolean" },
	},
};

export default meta;

type Story = StoryObj<typeof Switch>;

export const Default: Story = {};

export const DefaultChecked: Story = { args: { defaultChecked: true } };

export const Disabled: Story = { args: { disabled: true } };

export const Controlled: Story = {
	render: () => {
		const [checked, setChecked] = useState(false);
		return (
			<div className="flex items-center gap-2 text-sm">
				<Switch
					id="switch-controlled"
					checked={checked}
					onCheckedChange={setChecked}
				/>
				<label htmlFor="switch-controlled">
					Notifications — {checked ? "on" : "off"}
				</label>
			</div>
		);
	},
};

export const WithLabel: Story = {
	render: () => (
		<div className="flex items-center gap-2 text-sm">
			<Switch id="switch-with-label" defaultChecked />
			<label htmlFor="switch-with-label">Enable sound effects</label>
		</div>
	),
};
