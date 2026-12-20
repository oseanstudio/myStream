import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { Button } from "../button";
import {
	CUSTOMERS,
	DE_LABELS,
	searchCustomers,
	TAGS,
} from "../combobox/fixtures";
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
import { MultiSelect } from "./index";

const meta: Meta<typeof MultiSelect> = {
	title: "multi-select/MultiSelect",
	component: MultiSelect,
};

export default meta;

type Story = StoryObj<typeof MultiSelect>;

const labels = {
	...DE_LABELS,
	listbox: "Kunden",
	remove: (label: string) => `${label} entfernen`,
};

/** Customers from the server as chips; Backspace takes the last one off. */
export const Search: Story = {
	render: () => {
		const [value, setValue] = useState<string[]>(["c-1001", "c-1006"]);
		return (
			<div className="max-w-md p-4">
				<Field label="Sammelrechnung für" hint="Mehrere Kunden wählen">
					{(ids) => (
						<MultiSelect
							{...ids}
							value={value}
							onChange={setValue}
							onSearch={searchCustomers}
							selected={CUSTOMERS.filter((c) => value.includes(c.value))}
							labels={labels}
							placeholder="Kunden suchen"
						/>
					)}
				</Field>
			</div>
		);
	},
};

/** A fixed list, compact, English: chips wrap onto new lines as they are added. */
export const Static: Story = {
	render: () => {
		const [value, setValue] = useState<string[]>(["t1", "t4", "t5", "t8"]);
		return (
			<div className="max-w-sm p-4">
				<Field label="Tags">
					{(ids) => (
						<MultiSelect
							{...ids}
							size="sm"
							value={value}
							onChange={setValue}
							options={TAGS}
							labels={{
								listbox: "Tags",
								loading: "Loading",
								empty: "No such tag",
								error: "Couldn't load the tags",
								retry: "Try again",
								remove: (l) => `Remove ${l}`,
							}}
							placeholder="Add a tag"
						/>
					)}
				</Field>
			</div>
		);
	},
};

/** The list opens above the dialog; choosing keeps it open for the next one. */
export const InsideDialog: Story = {
	render: () => {
		const [value, setValue] = useState<string[]>([]);
		return (
			<div className="p-4">
				<Dialog>
					<DialogTrigger asChild>
						<Button>Kunden markieren</Button>
					</DialogTrigger>
					<DialogContent className="max-w-md">
						<DialogHeader>
							<DialogTitle>Kunden markieren</DialogTitle>
							<DialogDescription>
								Die Markierung gilt für alle gewählten Kunden.
							</DialogDescription>
						</DialogHeader>
						<Field label="Tags">
							{(ids) => (
								<MultiSelect
									{...ids}
									value={value}
									onChange={setValue}
									options={TAGS}
									labels={{
										...labels,
										listbox: "Tags",
										empty: "Kein Tag gefunden",
									}}
									placeholder="Tag wählen"
								/>
							)}
						</Field>
						<DialogFooter>
							<Button variant="outline">Abbrechen</Button>
							<Button disabled={value.length === 0}>Markieren</Button>
						</DialogFooter>
					</DialogContent>
				</Dialog>
			</div>
		);
	},
};
