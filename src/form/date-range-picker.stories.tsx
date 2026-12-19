import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { InDialog } from "../../.storybook/story-frame";
import {
	type DateRange,
	DateRangePicker,
	lastMonth,
	lastQuarter,
	lastYear,
	thisMonth,
	thisQuarter,
	thisYear,
} from "./date-range-picker";
import { Label } from "./label";

const meta: Meta<typeof DateRangePicker> = {
	title: "form/DateRangePicker",
	component: DateRangePicker,
};

export default meta;

type Story = StoryObj<typeof DateRangePicker>;

const TODAY = "2026-12-19";

const TEXT = {
	"en-US": {
		open: "Date range",
		from: "From",
		to: "To",
		previousMonth: "Previous month",
		nextMonth: "Next month",
		presets: [
			"This month",
			"Last month",
			"This quarter",
			"Last quarter",
			"This year",
			"Last year",
		],
		placeholder: "Any date",
	},
	"de-DE": {
		open: "Zeitraum",
		from: "Von",
		to: "Bis",
		previousMonth: "Vorheriger Monat",
		nextMonth: "Nächster Monat",
		presets: [
			"Dieser Monat",
			"Letzter Monat",
			"Dieses Quartal",
			"Letztes Quartal",
			"Dieses Jahr",
			"Letztes Jahr",
		],
		placeholder: "Beliebiges Datum",
	},
} as const;

const Host = ({
	initial = { from: "2026-12-01", to: "2026-12-19" },
	withPresets = true,
	...rest
}: {
	initial?: DateRange;
	withPresets?: boolean;
} & Partial<React.ComponentProps<typeof DateRangePicker>>) => {
	const [value, setValue] = useState<DateRange>(initial);
	return (
		<div className="flex w-full max-w-md flex-col gap-4">
			{(["en-US", "de-DE"] as const).map((locale) => {
				const t = TEXT[locale];
				const ranges = [
					thisMonth(TODAY),
					lastMonth(TODAY),
					thisQuarter(TODAY),
					lastQuarter(TODAY),
					thisYear(TODAY),
					lastYear(TODAY),
				];
				return (
					<div key={locale} className="flex flex-col gap-1.5">
						<Label id={`range-${locale}`}>{locale}</Label>
						<DateRangePicker
							aria-labelledby={undefined}
							locale={locale}
							today={TODAY}
							value={value}
							onValueChange={setValue}
							placeholder={t.placeholder}
							labels={t}
							presets={
								withPresets
									? ranges.map((range, i) => ({
											label: t.presets[i] ?? "",
											range,
										}))
									: undefined
							}
							{...rest}
						/>
					</div>
				);
			})}
			<p data-testid="value" className="text-muted-foreground text-xs">
				value = {JSON.stringify(value)}
			</p>
		</div>
	);
};

export const Default: Story = { render: () => <Host /> };

export const NoPresets: Story = { render: () => <Host withPresets={false} /> };

export const Empty: Story = {
	render: () => <Host initial={{ from: null, to: null }} />,
};

export const OpenEnded: Story = {
	render: () => <Host initial={{ from: "2026-11-01", to: null }} />,
};

export const Small: Story = { render: () => <Host size="sm" /> };

export const Disabled: Story = { render: () => <Host disabled /> };

export const InADialog: Story = {
	render: () => (
		<InDialog title="Report period">
			<Host />
		</InDialog>
	),
};
