import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "../card";
import { SortableList } from "./index";

const meta: Meta<typeof SortableList> = {
	title: "sortable-list/SortableList",
	component: SortableList,
};

export default meta;

type Story = StoryObj<typeof SortableList>;

type Line = { id: string; title: string; detail: string; amount: string };

const LINES: Line[] = [
	{
		id: "l1",
		title: "Konzeption und Workshop",
		detail: "2 Tage à 1.200,00 €",
		amount: "2.400,00 €",
	},
	{
		id: "l2",
		title: "Webdesign, Relaunch Unternehmensseite",
		detail: "36 Std. à 95,00 €",
		amount: "3.420,00 €",
	},
	{
		id: "l3",
		title: "Umsetzung Redaktionssystem",
		detail: "pauschal",
		amount: "4.800,00 €",
	},
	{
		id: "l4",
		title: "Schulung für die Redaktion",
		detail: "4 Std. à 110,00 €",
		amount: "440,00 €",
	},
	{
		id: "l5",
		title: "Hosting, erstes Jahr",
		detail: "12 Monate à 29,00 €",
		amount: "348,00 €",
	},
];

const de = {
	handle: (name: string) => `${name} verschieben`,
	instructions:
		"Leertaste hebt die Position an, die Pfeiltasten verschieben sie, die Leertaste setzt sie ab, Escape bricht ab.",
	lifted: (name: string, at: number, of: number) =>
		`${name} angehoben, Position ${at} von ${of}`,
	moved: (name: string, at: number, of: number) =>
		`${name}, Position ${at} von ${of}`,
	dropped: (name: string, at: number, of: number) =>
		`${name} abgelegt, Position ${at} von ${of}`,
	cancelled: (name: string, at: number, of: number) =>
		`Abgebrochen, ${name} zurück auf Position ${at} von ${of}`,
};

/** Drag by the grip, or Space then Up and Down: the order of an invoice's lines. */
export const Lines: Story = {
	render: () => {
		const [lines, setLines] = useState(LINES);
		return (
			<Card className="max-w-2xl">
				<CardHeader>
					<CardTitle>Positionen</CardTitle>
				</CardHeader>
				<CardContent>
					<SortableList
						items={lines}
						getId={(l) => l.id}
						getName={(l) => l.title}
						onReorder={setLines}
						labels={de}
						renderItem={(l, i) => (
							<div className="flex min-w-0 items-center justify-between gap-3">
								<div className="min-w-0">
									<p className="truncate text-sm font-medium">
										{i + 1}. {l.title}
									</p>
									<p className="truncate text-xs text-muted-foreground">
										{l.detail}
									</p>
								</div>
								<p className="shrink-0 text-sm tabular-nums">{l.amount}</p>
							</div>
						)}
					/>
				</CardContent>
			</Card>
		);
	},
};

/** A short list in English, rows with a single line. */
export const Methods: Story = {
	render: () => {
		const [methods, setMethods] = useState([
			{ id: "sepa", name: "SEPA direct debit" },
			{ id: "card", name: "Credit card" },
			{ id: "transfer", name: "Bank transfer" },
		]);
		return (
			<div className="max-w-sm p-4">
				<SortableList
					items={methods}
					getId={(m) => m.id}
					getName={(m) => m.name}
					onReorder={setMethods}
					labels={{
						handle: (n) => `Move ${n}`,
						instructions:
							"Space lifts the row, arrow keys move it, Space drops it, Escape cancels.",
						lifted: (n, a, o) => `${n} lifted, position ${a} of ${o}`,
						moved: (n, a, o) => `${n}, position ${a} of ${o}`,
						dropped: (n, a, o) => `${n} dropped, position ${a} of ${o}`,
						cancelled: (n, a, o) =>
							`Cancelled, ${n} back at position ${a} of ${o}`,
					}}
					renderItem={(m) => <p className="text-sm">{m.name}</p>}
				/>
			</div>
		);
	},
};
