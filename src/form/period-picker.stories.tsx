import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { InDialog } from "../../.storybook/story-frame";
import { type PeriodKind, PeriodPicker } from "./period-picker";

const meta: Meta<typeof PeriodPicker> = {
	title: "form/PeriodPicker",
	component: PeriodPicker,
};

export default meta;

type Story = StoryObj<typeof PeriodPicker>;

const LABELS = {
	"en-US": { previous: "Previous period", next: "Next period" },
	"de-DE": { previous: "Voriger Zeitraum", next: "Nächster Zeitraum" },
} as const;

const Host = ({
	initial,
	kinds = ["month", "quarter", "year"],
	...rest
}: {
	initial: string;
	kinds?: PeriodKind[];
} & Partial<React.ComponentProps<typeof PeriodPicker>>) => {
	const [value, setValue] = useState(initial);
	return (
		<div className="flex w-full max-w-md flex-col gap-4">
			{(["en-US", "de-DE"] as const).map((locale) => (
				<PeriodPicker
					key={locale}
					locale={locale}
					kinds={kinds}
					value={value}
					onValueChange={setValue}
					labels={LABELS[locale]}
					quarterLabel={locale === "de-DE" ? (q) => `${q}. Quartal` : undefined}
					{...rest}
				/>
			))}
			<p data-testid="value" className="text-muted-foreground text-xs">
				value = {value}
			</p>
		</div>
	);
};

export const Month: Story = { render: () => <Host initial="2026-12" /> };

export const Quarter: Story = { render: () => <Host initial="2026-Q4" /> };

export const Year: Story = { render: () => <Host initial="2026" /> };

export const MonthsOnly: Story = {
	render: () => <Host initial="2026-12" kinds={["month"]} />,
};

export const Small: Story = {
	render: () => <Host initial="2026-12" size="sm" />,
};

export const Disabled: Story = {
	render: () => <Host initial="2026-12" disabled />,
};

export const InADialog: Story = {
	render: () => (
		<InDialog title="Reporting period">
			<Host initial="2026-12" />
		</InDialog>
	),
};
