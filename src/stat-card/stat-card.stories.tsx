import type { Meta, StoryObj } from "@storybook/react-vite";
import { AnimatedButton } from "@unom/ui/button";
import { AlertTriangle, Gamepad2, Gauge, HardDrive } from "lucide-react";
import { useState } from "react";
import { StatCard } from "./index";

const meta: Meta<typeof StatCard> = {
	title: "stat-card/StatCard",
	component: StatCard,
	argTypes: {
		tone: {
			control: "select",
			options: ["default", "success", "warn", "error"],
		},
	},
};

export default meta;

type Story = StoryObj<typeof StatCard>;

export const Default: Story = {
	args: {
		label: "Games indexed",
		value: 1284,
		hint: "across 3 sources",
		icon: Gamepad2,
		className: "max-w-56",
	},
};

/**
 * Two cards side by side: the left one is inert, the right one has an `onClick`.
 *
 * Only the interactive one lifts, shows a pointer and takes focus. Hover both — if the static
 * card moves, the component is promising a click it cannot deliver, which is the regression this
 * story exists to catch.
 */
export const InteractiveVsStatic: Story = {
	render: () => (
		<div className="grid max-w-lg gap-4 sm:grid-cols-2">
			<StatCard label="Static — no onClick" value={1284} icon={Gamepad2} />
			<StatCard
				label="Interactive — has onClick"
				value={342}
				hint="click me"
				icon={Gauge}
				onClick={() => {}}
			/>
		</div>
	),
};

export const Grid: Story = {
	render: () => (
		<div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
			<StatCard label="Games indexed" value={1284} icon={Gamepad2} />
			<StatCard
				label="Scan speed"
				value={342}
				hint="entries / s"
				icon={Gauge}
				tone="success"
			/>
			<StatCard
				label="Disk usage"
				value="87%"
				hint="of quota"
				icon={HardDrive}
				tone="warn"
			/>
			<StatCard
				label="Failed imports"
				value={3}
				icon={AlertTriangle}
				tone="error"
			/>
		</div>
	),
};

export const LiveValue: Story = {
	render: () => {
		const [value, setValue] = useState(1284);
		return (
			<div className="flex max-w-56 flex-col items-start gap-3">
				<StatCard
					label="Games indexed"
					value={value}
					hint="AnimateNumber rolls per digit"
					icon={Gamepad2}
				/>
				<AnimatedButton
					size="sm"
					onClick={() =>
						setValue((v) => v + Math.floor(Math.random() * 90) + 1)
					}
				>
					Add entries
				</AnimatedButton>
			</div>
		);
	},
};
