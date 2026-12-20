import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { Button } from "../button";
import { TAGS } from "../combobox/fixtures";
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
import { TagInput } from "./index";

const meta: Meta<typeof TagInput> = {
	title: "tag-input/TagInput",
	component: TagInput,
};

export default meta;

type Story = StoryObj<typeof TagInput>;

const de = {
	remove: (tag: string) => `${tag} entfernen`,
	suggestions: {
		listbox: "Vorschläge",
		loading: "Vorschläge werden geladen",
		empty: "Keine Vorschläge",
		error: "Die Vorschläge ließen sich nicht laden",
		retry: "Erneut versuchen",
	},
};

/** Enter or a comma adds the text; a tag already there is dropped; five at most, 24 characters each. */
export const Default: Story = {
	render: () => {
		const [value, setValue] = useState<string[]>(["Stammkunde", "Skonto"]);
		return (
			<div className="max-w-md p-4">
				<Field
					label="Tags"
					hint="Mit Enter oder Komma hinzufügen, höchstens fünf"
				>
					{(ids) => (
						<TagInput
							{...ids}
							value={value}
							onChange={setValue}
							max={5}
							maxLength={24}
							options={TAGS}
							labels={de}
							placeholder="Neuer Tag"
						/>
					)}
				</Field>
			</div>
		);
	},
};

/** No suggestions: a plain list of free text, compact, English. */
export const Plain: Story = {
	render: () => {
		const [value, setValue] = useState<string[]>(["billing@acme.example"]);
		return (
			<div className="max-w-sm p-4">
				<Field
					label="Send copies to"
					hint="Paste a list; commas and line breaks separate it"
				>
					{(ids) => (
						<TagInput
							{...ids}
							size="sm"
							value={value}
							onChange={setValue}
							labels={{ remove: (t) => `Remove ${t}` }}
							placeholder="name@example.com"
						/>
					)}
				</Field>
			</div>
		);
	},
};

/** The suggestions open above the dialog; Escape closes them first and keeps the text. */
export const InsideDialog: Story = {
	render: () => {
		const [value, setValue] = useState<string[]>([]);
		return (
			<div className="p-4">
				<Dialog>
					<DialogTrigger asChild>
						<Button>Rechnung markieren</Button>
					</DialogTrigger>
					<DialogContent className="max-w-md">
						<DialogHeader>
							<DialogTitle>RE-2026-0044 markieren</DialogTitle>
							<DialogDescription>
								Tags helfen beim Filtern der Rechnungsliste.
							</DialogDescription>
						</DialogHeader>
						<Field label="Tags">
							{(ids) => (
								<TagInput
									{...ids}
									value={value}
									onChange={setValue}
									options={TAGS}
									labels={de}
									placeholder="Neuer Tag"
								/>
							)}
						</Field>
						<DialogFooter>
							<Button variant="outline">Abbrechen</Button>
							<Button>Speichern</Button>
						</DialogFooter>
					</DialogContent>
				</Dialog>
			</div>
		);
	},
};
