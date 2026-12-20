import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { InDialog } from "../../.storybook/story-frame";
import { DatePicker } from "./date-picker";
import { Label } from "./label";

const meta: Meta<typeof DatePicker> = {
	title: "form/DatePicker",
	component: DatePicker,
};

export default meta;

type Story = StoryObj<typeof DatePicker>;

const LABELS = {
	en: {
		open: "Open calendar",
		previousMonth: "Previous month",
		nextMonth: "Next month",
	},
	de: {
		open: "Kalender öffnen",
		previousMonth: "Vorheriger Monat",
		nextMonth: "Nächster Monat",
	},
};

const Host = ({
	initial = "2026-12-24",
	...rest
}: { initial?: string | null } & Partial<
	React.ComponentProps<typeof DatePicker>
>) => {
	const [value, setValue] = useState<string | null>(initial);
	return (
		<div className="flex w-full max-w-xl flex-col gap-4">
			{(["en-US", "de-DE"] as const).map((locale) => (
				<div key={locale} className="flex flex-col gap-1.5">
					<Label htmlFor={`dp-${locale}`}>{locale}</Label>
					<DatePicker
						id={`dp-${locale}`}
						locale={locale}
						labels={locale === "en-US" ? LABELS.en : LABELS.de}
						value={value}
						onValueChange={setValue}
						{...rest}
					/>
				</div>
			))}
			<p data-testid="value" className="text-muted-foreground text-xs">
				value = {JSON.stringify(value)}
			</p>
		</div>
	);
};

export const Default: Story = { render: () => <Host /> };

export const Empty: Story = { render: () => <Host initial={null} clearable /> };

export const Small: Story = { render: () => <Host size="sm" /> };

export const Disabled: Story = { render: () => <Host disabled /> };

export const Invalid: Story = { render: () => <Host aria-invalid /> };

/** Typing something that is no date puts the last value back and sets `aria-invalid` until the next edit. */
export const Bounded: Story = {
	render: () => <Host min="2026-12-01" max="2027-01-31" />,
};

export const InADialog: Story = {
	render: () => (
		<InDialog title="Invoice date">
			<Host />
		</InDialog>
	),
};
