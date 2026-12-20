"use client";

// Charts in the theme's own colours, over recharts 3 (an optional peer). A series takes its
// colour from `--chart-1` to `--chart-5`, so a theme or a dark scheme recolours it; no colour
// is written down here.
import { cn } from "@unom/ui/lib/utils";
import { useReducedMotion } from "motion/react";
import {
	Children,
	cloneElement,
	type FC,
	type ReactElement,
	type ReactNode,
	useEffect,
	useId,
	useState,
} from "react";
import {
	Bar,
	type BarProps,
	CartesianGrid,
	Legend,
	Line,
	type LineProps,
	ResponsiveContainer,
	Tooltip,
	type TooltipContentProps,
	type TooltipProps,
	XAxis,
	type XAxisProps,
	YAxis,
	type YAxisProps,
} from "recharts";

/** Which of the theme's five series colours: `--chart-1` to `--chart-5`. */
export type ChartColor = 1 | 2 | 3 | 4 | 5;

/** The CSS colour of series `n` (wraps past five). */
export const chartColor = (n: number) =>
	`var(--chart-${((Math.max(1, Math.round(n)) - 1) % 5) + 1})`;

// `inherit`: recharts measures a tick's width in a span on the page, so the font must be the page's.
const TICK = {
	fontSize: 11,
	fontFamily: "inherit",
	fill: "var(--muted-foreground)",
} as const;

export type ChartColumn<Row> = {
	/** The field of a row. */
	key: keyof Row & string;
	/** The column's name, as the chart's table and legend read it. */
	label: string;
	/** The value as a person reads it: a currency, a date. Defaults to `String`. */
	format?: (value: Row[keyof Row & string]) => string;
};

type ChartElement = ReactElement<{
	data?: unknown;
	accessibilityLayer?: boolean;
}>;

/**
 * A titled chart on a fixed aspect. The chart (`children`, one recharts chart such as
 * `<BarChart>`) mounts on the client only and gets `data` from here, so the picture and the
 * visually hidden table beside it, which is what a screen reader reads, hold the same numbers.
 * With no rows, `empty` stands in its place.
 */
export function ChartFrame<Row extends Record<string, unknown>>({
	title,
	description,
	data,
	columns,
	empty,
	aspect = 2,
	as: Heading = "h3",
	className,
	children,
}: {
	title: string;
	description?: string;
	data: readonly Row[];
	/** The table's columns, the first naming each row; usually the x field, then the series. */
	columns: readonly ChartColumn<Row>[];
	/** Said in place of the chart when `data` is empty, e.g. "No invoices yet". */
	empty: ReactNode;
	/** Width over height. */
	aspect?: number;
	as?: "h2" | "h3" | "h4";
	className?: string;
	children: ChartElement;
}) {
	const id = useId();
	const [mounted, setMounted] = useState(false);
	useEffect(() => setMounted(true), []);
	const chart = Children.only(children);
	return (
		<figure
			aria-labelledby={`${id}-title`}
			aria-describedby={description ? `${id}-desc` : undefined}
			className={cn("min-w-0 space-y-3", className)}
		>
			<div className="space-y-0.5">
				<Heading id={`${id}-title`} className="text-sm font-medium">
					{title}
				</Heading>
				{description && (
					<p id={`${id}-desc`} className="text-xs text-muted-foreground">
						{description}
					</p>
				)}
			</div>
			<div style={{ aspectRatio: aspect }} className="relative w-full min-w-0">
				{data.length === 0 ? (
					<p className="absolute inset-0 grid place-items-center rounded-lg border border-dashed p-4 text-center text-sm text-muted-foreground">
						{empty}
					</p>
				) : (
					// The picture is for the eyes; the table below is for everything else.
					mounted && (
						<div aria-hidden className="absolute inset-0">
							<ResponsiveContainer width="100%" height="100%">
								{cloneElement(chart, { data, accessibilityLayer: false })}
							</ResponsiveContainer>
						</div>
					)
				)}
			</div>
			{data.length > 0 && (
				// A block around the table: `sr-only` clips a block, not a table.
				<div className="sr-only">
					<table>
						<caption>{title}</caption>
						<thead>
							<tr>
								{columns.map((c) => (
									<th key={c.key} scope="col">
										{c.label}
									</th>
								))}
							</tr>
						</thead>
						<tbody>
							{data.map((row, i) => (
								// biome-ignore lint/suspicious/noArrayIndexKey: rows have no id; the table is rebuilt from `data` as a whole.
								<tr key={i}>
									{columns.map((c, j) => {
										const v = row[c.key];
										const text = c.format ? c.format(v) : String(v ?? "");
										return j === 0 ? (
											<th key={c.key} scope="row">
												{text}
											</th>
										) : (
											<td key={c.key}>{text}</td>
										);
									})}
								</tr>
							))}
						</tbody>
					</table>
				</div>
			)}
		</figure>
	);
}

/** Horizontal rules only, in the border colour. */
export const ChartGrid: FC = () => (
	<CartesianGrid
		vertical={false}
		stroke="var(--border)"
		strokeDasharray="3 3"
	/>
);

/** The x axis: quiet ticks, one baseline. Takes recharts' own props. */
export const ChartXAxis: FC<XAxisProps> = (props) => (
	<XAxis
		tick={TICK}
		tickLine={false}
		tickMargin={8}
		interval="equidistantPreserveStart"
		axisLine={{ stroke: "var(--border)" }}
		{...props}
	/>
);

/** The y axis: quiet ticks, no line, 56 px for the labels; pass `width` for longer ones. Keep a unit with its number by a no-break space. */
export const ChartYAxis: FC<YAxisProps> = (props) => (
	<YAxis
		tick={TICK}
		tickLine={false}
		axisLine={false}
		tickMargin={4}
		width={56}
		{...props}
	/>
);

/** The series' names, as small dots and quiet text. */
export const ChartLegend: FC = () => (
	<Legend
		iconType="circle"
		iconSize={8}
		wrapperStyle={{ fontSize: 12 }}
		formatter={(name: string) => (
			<span className="text-muted-foreground">{name}</span>
		)}
	/>
);

const TooltipBody = ({
	active,
	payload,
	label,
	format,
	labelFormat,
}: TooltipContentProps & {
	format?: (value: number, name: string) => string;
	labelFormat?: (label: unknown) => string;
}) => {
	if (!active || !payload?.length) return null;
	return (
		<div className="min-w-32 rounded-md border bg-popover px-3 py-2 text-xs text-popover-foreground shadow-md">
			<p className="mb-1 font-medium">
				{labelFormat ? labelFormat(label) : String(label ?? "")}
			</p>
			<ul className="space-y-0.5">
				{payload.map((p) => (
					<li key={String(p.dataKey)} className="flex items-center gap-2">
						<span
							aria-hidden
							className="size-2 shrink-0 rounded-full"
							style={{ background: p.color }}
						/>
						<span className="text-muted-foreground">{p.name}</span>
						<span className="ml-auto pl-3 font-medium tabular-nums">
							{format && typeof p.value === "number"
								? format(p.value, String(p.name))
								: String(p.value ?? "")}
						</span>
					</li>
				))}
			</ul>
		</div>
	);
};

/** The hover card: the x label, then each series' value. Pass `format` for money, dates. */
export const ChartTooltip: FC<
	Omit<TooltipProps, "content"> & {
		/** A series' value as text, e.g. a currency. */
		format?: (value: number, name: string) => string;
		/** The x label as text, e.g. a month's name. */
		labelFormat?: (label: unknown) => string;
	}
> = ({ format, labelFormat, ...props }) => {
	const reduce = useReducedMotion();
	return (
		<Tooltip
			cursor={{
				fill: "var(--muted)",
				fillOpacity: 0.6,
				stroke: "var(--border)",
			}}
			isAnimationActive={!reduce}
			content={(p: TooltipContentProps) => (
				<TooltipBody {...p} format={format} labelFormat={labelFormat} />
			)}
			{...props}
		/>
	);
};

/** A bar series in a theme colour, rounded at the top; still under reduced motion. */
export const BarSeries: FC<
	Omit<BarProps, "fill" | "ref" | "color"> & { color?: ChartColor }
> = ({ color = 1, ...props }) => {
	const reduce = useReducedMotion();
	return (
		<Bar
			fill={chartColor(color)}
			radius={[4, 4, 0, 0]}
			maxBarSize={40}
			isAnimationActive={!reduce}
			{...props}
		/>
	);
};

/** A line series in a theme colour; still under reduced motion. */
export const LineSeries: FC<
	Omit<LineProps, "stroke" | "ref" | "color"> & { color?: ChartColor }
> = ({ color = 1, ...props }) => {
	const reduce = useReducedMotion();
	return (
		<Line
			type="monotone"
			stroke={chartColor(color)}
			strokeWidth={2}
			dot={false}
			activeDot={{ r: 4, fill: chartColor(color), stroke: "var(--card)" }}
			isAnimationActive={!reduce}
			{...props}
		/>
	);
};
