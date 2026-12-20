import type { Meta, StoryObj } from "@storybook/react-vite";
import { BarChart, LineChart } from "recharts";
import { Card, CardContent } from "../card";
import {
	BarSeries,
	ChartFrame,
	ChartGrid,
	ChartLegend,
	ChartTooltip,
	ChartXAxis,
	ChartYAxis,
	LineSeries,
} from "./index";

const meta: Meta<typeof ChartFrame> = {
	title: "chart/Chart",
	component: ChartFrame,
};

export default meta;

type Story = StoryObj<typeof ChartFrame>;

const eur = new Intl.NumberFormat("de-DE", {
	style: "currency",
	currency: "EUR",
	maximumFractionDigits: 0,
});
const gbp = new Intl.NumberFormat("en-GB", {
	style: "currency",
	currency: "GBP",
	notation: "compact",
	maximumFractionDigits: 0,
});
const monthsEn = Array.from({ length: 12 }, (_, i) =>
	new Intl.DateTimeFormat("en-GB", { month: "short" }).format(
		new Date(2026, i, 1),
	),
);

const MONTHS = [
	"Jan",
	"Feb",
	"Mär",
	"Apr",
	"Mai",
	"Jun",
	"Jul",
	"Aug",
	"Sep",
	"Okt",
	"Nov",
	"Dez",
];
const PAID = [
	12400, 9800, 15200, 13100, 17900, 14300, 11800, 9200, 16400, 18800, 15500,
	21400,
];
const OPEN = [
	2100, 3400, 1800, 4200, 2600, 5100, 3900, 6200, 2800, 3300, 7400, 9600,
];

const revenue = MONTHS.map((month, i) => ({
	month,
	paid: PAID[i] ?? 0,
	open: OPEN[i] ?? 0,
}));

const columns = [
	{ key: "month", label: "Monat" },
	{
		key: "paid",
		label: "Bezahlt",
		format: (v: unknown) => eur.format(Number(v)),
	},
	{
		key: "open",
		label: "Offen",
		format: (v: unknown) => eur.format(Number(v)),
	},
] as const;

/** Two series from `--chart-1` and `--chart-2`; the hidden table beside it holds the same numbers. */
export const Bars: Story = {
	render: () => (
		<Card className="max-w-3xl">
			<CardContent>
				<ChartFrame
					title="Umsatz pro Monat"
					description="Bezahlte und offene Rechnungen, 2026"
					data={revenue}
					columns={columns}
					empty="Noch keine Rechnungen"
				>
					<BarChart accessibilityLayer={false}>
						<ChartGrid />
						<ChartXAxis dataKey="month" />
						<ChartYAxis tickFormatter={(v: number) => eur.format(v)} />
						<ChartTooltip format={(v) => eur.format(v)} />
						<ChartLegend />
						<BarSeries dataKey="paid" name="Bezahlt" color={1} stackId="a" />
						<BarSeries dataKey="open" name="Offen" color={2} stackId="a" />
					</BarChart>
				</ChartFrame>
			</CardContent>
		</Card>
	),
};

/** Lines in the third and fourth colours; English table labels. */
export const Lines: Story = {
	render: () => {
		const rows = monthsEn.map((month, i) => ({
			month,
			invoiced: (PAID[i] ?? 0) + (OPEN[i] ?? 0),
			expenses: Math.round((PAID[i] ?? 0) * 0.42),
		}));
		return (
			<Card className="max-w-3xl">
				<CardContent>
					<ChartFrame
						title="Invoiced against expenses"
						description="Per month, 2026"
						data={rows}
						aspect={2.4}
						columns={[
							{ key: "month", label: "Month" },
							{ key: "invoiced", label: "Invoiced" },
							{ key: "expenses", label: "Expenses" },
						]}
						empty="No data yet"
					>
						<LineChart>
							<ChartGrid />
							<ChartXAxis dataKey="month" />
							<ChartYAxis tickFormatter={(v: number) => gbp.format(v)} />
							<ChartTooltip />
							<ChartLegend />
							<LineSeries dataKey="invoiced" name="Invoiced" color={3} />
							<LineSeries dataKey="expenses" name="Expenses" color={4} />
						</LineChart>
					</ChartFrame>
				</CardContent>
			</Card>
		);
	},
};

/** No rows: the frame keeps its shape and says so. */
export const Empty: Story = {
	render: () => (
		<Card className="max-w-3xl">
			<CardContent>
				<ChartFrame
					title="Umsatz pro Monat"
					description="Bezahlte und offene Rechnungen, 2026"
					data={[]}
					columns={columns}
					empty="Noch keine Rechnungen in diesem Jahr"
				>
					<BarChart>
						<BarSeries dataKey="paid" />
					</BarChart>
				</ChartFrame>
			</CardContent>
		</Card>
	),
};

/** All five colours of the theme, one bar each. */
export const Palette: Story = {
	render: () => (
		<Card className="max-w-3xl">
			<CardContent>
				<ChartFrame
					title="Die fünf Reihenfarben"
					data={[{ n: "Reihe", a: 5, b: 4, c: 3, d: 2, e: 1 }]}
					aspect={3}
					columns={[
						{ key: "n", label: "Name" },
						{ key: "a", label: "1" },
						{ key: "b", label: "2" },
						{ key: "c", label: "3" },
						{ key: "d", label: "4" },
						{ key: "e", label: "5" },
					]}
					empty="Leer"
				>
					<BarChart>
						<ChartGrid />
						<ChartXAxis dataKey="n" />
						<ChartYAxis />
						<ChartTooltip />
						<BarSeries dataKey="a" color={1} name="Eins" />
						<BarSeries dataKey="b" color={2} name="Zwei" />
						<BarSeries dataKey="c" color={3} name="Drei" />
						<BarSeries dataKey="d" color={4} name="Vier" />
						<BarSeries dataKey="e" color={5} name="Fünf" />
					</BarChart>
				</ChartFrame>
			</CardContent>
		</Card>
	),
};
