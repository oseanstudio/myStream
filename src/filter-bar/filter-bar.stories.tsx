import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { Button } from "../button";
import { Segmented } from "../segmented";
import {
	ActiveFilters,
	FilterBar,
	FilterChip,
	SearchField,
	useDebounced,
} from "./index";

const meta: Meta<typeof FilterBar> = {
	title: "filter-bar/FilterBar",
	component: FilterBar,
};

export default meta;

type Story = StoryObj<typeof FilterBar>;

const search = { label: "Rechnungen durchsuchen", clear: "Suche leeren" };

/** The search commits 300 ms after typing pauses; the count below shows what the caller heard. */
export const Default: Story = {
	render: () => {
		const [q, setQ] = useState("");
		const [status, setStatus] = useState("all");
		const [heard, setHeard] = useState(0);
		return (
			<div className="flex max-w-3xl flex-col gap-3 p-4">
				<FilterBar
					search={
						<SearchField
							value={q}
							onValueChange={(v) => {
								setQ(v);
								setHeard((n) => n + 1);
							}}
							debounceMs={300}
							labels={search}
							placeholder="Nummer oder Kunde"
						/>
					}
					trailing={
						<Button variant="outline" size="sm">
							Exportieren
						</Button>
					}
				>
					<Segmented
						label="Status"
						value={status}
						onPick={setStatus}
						options={[
							["all", "Alle"],
							["open", "Offen"],
							["overdue", "Überfällig"],
							["paid", "Bezahlt"],
						]}
					/>
				</FilterBar>
				<p className="text-xs text-muted-foreground">
					Suche: „{q}“ · {heard}× gemeldet
				</p>
			</div>
		);
	},
};

/** Chips for what is in force, one button for all of it. */
export const Active: Story = {
	render: () => {
		const [filters, setFilters] = useState([
			{ id: "status", label: "Status: Überfällig" },
			{ id: "customer", label: "Kunde: Ingenieurbüro Hoffmann-Weißenfels" },
			{ id: "range", label: "November 2026" },
		]);
		return (
			<div className="max-w-xl p-4">
				<ActiveFilters
					filters={filters}
					onRemove={(id) => setFilters((f) => f.filter((x) => x.id !== id))}
					onClear={() => setFilters([])}
					labels={{
						label: "Aktive Filter",
						remove: (l) => `Filter entfernen: ${l}`,
						clearAll: "Alle zurücksetzen",
					}}
				/>
			</div>
		);
	},
};

export const Chip: Story = {
	render: () => (
		<div className="flex flex-wrap gap-2 p-4">
			<FilterChip label="Nur Anzeige" />
			<FilterChip
				label="Status: Offen"
				onRemove={() => {}}
				labels={{ remove: (l) => `Filter entfernen: ${l}` }}
			/>
		</div>
	),
};

/** `useDebounced` on its own. */
export const Hook: Story = {
	render: () => {
		const [v, setV] = useState("");
		const settled = useDebounced(v, 500);
		return (
			<div className="flex max-w-sm flex-col gap-2 p-4">
				<SearchField
					value={v}
					onValueChange={setV}
					labels={search}
					placeholder="Tippen…"
				/>
				<p className="text-xs text-muted-foreground">
					Nach 500 ms: „{settled}“
				</p>
			</div>
		);
	},
};
