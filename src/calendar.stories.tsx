import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { Calendar } from "./calendar";

const meta: Meta<typeof Calendar> = {
	title: "Calendar",
	component: Calendar,
	args: {
		locale: "en-US",
		today: "2026-12-19",
		labels: { previousMonth: "Previous month", nextMonth: "Next month" },
	},
};

export default meta;

type Story = StoryObj<typeof Calendar>;

const Picking = (props: React.ComponentProps<typeof Calendar>) => {
	const [value, setValue] = useState<string | null>(props.value ?? null);
	return (
		<div className="flex flex-col gap-2">
			<div className="w-fit rounded-lg border bg-popover text-popover-foreground">
				<Calendar {...props} value={value} onSelect={setValue} />
			</div>
			<p data-testid="value" className="text-muted-foreground text-xs">
				value = {JSON.stringify(value)}
			</p>
		</div>
	);
};

export const English: Story = {
	render: (args) => <Picking {...args} value="2026-12-24" />,
};

/** Monday first, the month and weekday names in German. */
export const German: Story = {
	args: {
		locale: "de-DE",
		labels: { previousMonth: "Vorheriger Monat", nextMonth: "Nächster Monat" },
	},
	render: (args) => <Picking {...args} value="2026-12-24" />,
};

export const Nothing: Story = { render: (args) => <Picking {...args} /> };

/** `min` and `max` grey out the days outside them, and the arrows stop at the ends. */
export const Bounded: Story = {
	args: { min: "2026-12-10", max: "2027-01-20" },
	render: (args) => <Picking {...args} value="2026-12-24" />,
};

export const Range: Story = {
	render: (args) => (
		<div className="w-fit rounded-lg border bg-popover text-popover-foreground">
			<Calendar {...args} rangeStart="2026-12-08" rangeEnd="2026-12-23" />
		</div>
	),
};

/** Only a start is set: the band follows the pointer and the keyboard. */
export const RangePreview: Story = {
	render: (args) => (
		<div className="w-fit rounded-lg border bg-popover text-popover-foreground">
			<Calendar {...args} rangeStart="2026-12-08" />
		</div>
	),
};

export const Sunday: Story = {
	args: { weekStartsOn: 0, locale: "de-DE" },
	render: (args) => <Picking {...args} value="2026-12-24" />,
};
