import type { Meta, StoryObj } from "@storybook/react-vite";
import { useMemo, useState } from "react";
import { Button } from "../button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
	DialogTrigger,
} from "../dialog";
import { Field } from "../field";
import {
	CUSTOMERS,
	DE_LABELS,
	failingOnce,
	PAYMENT_TERMS,
	searchCustomers,
	searchOutOfOrder,
} from "./fixtures";
import { Combobox, type Option } from "./index";

const meta: Meta<typeof Combobox> = {
	title: "combobox/Combobox",
	component: Combobox,
};

export default meta;

type Story = StoryObj<typeof Combobox>;

const labels = { ...DE_LABELS, clear: "Kunde entfernen" };

/** Asks the server as the person types; `Create` adds a customer that is not there yet. */
export const Search: Story = {
	render: () => {
		const [value, setValue] = useState<string | null>("c-1003");
		const [made, setMade] = useState<Option | null>(null);
		return (
			<div className="max-w-sm p-4">
				<Field label="Kunde" hint="Tippen, um zu suchen">
					{(ids) => (
						<Combobox
							{...ids}
							value={value}
							onChange={(v) => setValue(v)}
							onSearch={searchCustomers}
							selected={made ?? CUSTOMERS.find((c) => c.value === "c-1003")}
							onCreate={(text) => {
								const o = { value: `new-${text}`, label: text };
								setMade(o);
								setValue(o.value);
							}}
							labels={labels}
							footer="Höchstens 8 Kunden werden angezeigt"
							placeholder="Kunde wählen"
						/>
					)}
				</Field>
			</div>
		);
	},
};

/** A fixed list in the compact size, English strings; the unavailable term is skipped by the keys. */
export const Static: Story = {
	render: () => {
		const [value, setValue] = useState<string | null>(null);
		return (
			<div className="max-w-xs p-4">
				<Field label="Payment terms">
					{(ids) => (
						<Combobox
							{...ids}
							size="sm"
							value={value}
							onChange={(v) => setValue(v)}
							options={PAYMENT_TERMS.map((o) => ({
								...o,
								label: o.label
									.replace("Sofort fällig", "Due on receipt")
									.replace("Tage netto", "days net"),
								description: o.description && "Needs a credit check",
							}))}
							labels={{
								listbox: "Payment terms",
								loading: "Loading",
								empty: "No such terms",
								error: "Couldn't load the terms",
								retry: "Try again",
								clear: "Clear payment terms",
							}}
							placeholder="Choose terms"
						/>
					)}
				</Field>
			</div>
		);
	},
};

/** The first request fails: an error line and a Retry row, reached with the arrow keys too. */
export const Failing: Story = {
	render: () => {
		const search = useMemo(failingOnce, []);
		const [value, setValue] = useState<string | null>(null);
		return (
			<div className="max-w-sm p-4">
				<Field label="Kunde">
					{(ids) => (
						<Combobox
							{...ids}
							value={value}
							onChange={(v) => setValue(v)}
							onSearch={search}
							labels={labels}
							placeholder="Kunde wählen"
						/>
					)}
				</Field>
			</div>
		);
	},
};

/** A one-letter query answers in 1.5 s, a longer one in 0.1 s: the slow answer never lands. */
export const OutOfOrder: Story = {
	render: () => {
		const [value, setValue] = useState<string | null>(null);
		return (
			<div className="max-w-sm p-4">
				<Field label="Kunde">
					{(ids) => (
						<Combobox
							{...ids}
							value={value}
							onChange={(v) => setValue(v)}
							onSearch={searchOutOfOrder}
							debounceMs={150}
							labels={labels}
							placeholder="Kunde wählen"
						/>
					)}
				</Field>
			</div>
		);
	},
};

/** The popup paints above the dialog, and Escape closes it before the dialog. */
export const InsideDialog: Story = {
	render: () => {
		const [value, setValue] = useState<string | null>(null);
		return (
			<div className="p-4">
				<Dialog>
					<DialogTrigger asChild>
						<Button>Rechnung anlegen</Button>
					</DialogTrigger>
					<DialogContent className="max-w-md">
						<DialogHeader>
							<DialogTitle>Neue Rechnung</DialogTitle>
							<DialogDescription>
								Für wen soll die Rechnung ausgestellt werden?
							</DialogDescription>
						</DialogHeader>
						<Field label="Kunde">
							{(ids) => (
								<Combobox
									{...ids}
									value={value}
									onChange={(v) => setValue(v)}
									onSearch={searchCustomers}
									labels={labels}
									placeholder="Kunde wählen"
								/>
							)}
						</Field>
						<DialogFooter>
							<Button variant="outline">Abbrechen</Button>
							<Button disabled={!value}>Weiter</Button>
						</DialogFooter>
					</DialogContent>
				</Dialog>
			</div>
		);
	},
};
