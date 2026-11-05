import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { Segmented } from "./index";

const meta: Meta<typeof Segmented> = {
	title: "segmented/Segmented",
	component: Segmented,
};

export default meta;

type Story = StoryObj<typeof Segmented>;

export const Default: Story = {
	render: () => {
		const [value, setValue] = useState<"off" | "on" | "auto">("auto");
		return (
			<Segmented
				label="Updates"
				value={value}
				onPick={setValue}
				options={[
					["off", "Off"],
					["on", "On"],
					["auto", "Automatic"],
				]}
			/>
		);
	},
};
