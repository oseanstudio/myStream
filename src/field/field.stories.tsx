import type { Meta, StoryObj } from "@storybook/react-vite";
import { InputText } from "@unom/ui/form/input-text";
import { Card, CardContent, CardHeader, CardTitle } from "../card";
import { Field, FieldRow, FormSection, useField } from "./index";

const meta: Meta<typeof Field> = {
	title: "field/Field",
	component: Field,
};

export default meta;

type Story = StoryObj<typeof Field>;

/** Hint under the control; an error takes its place and is announced. */
export const Vertical: Story = {
	render: () => (
		<div className="grid max-w-sm gap-5 p-4">
			<Field
				label="Rechnungsnummer"
				hint="Wird automatisch fortlaufend vergeben"
			>
				{(ids) => <InputText {...ids} defaultValue="RE-2026-0054" />}
			</Field>
			<Field label="USt-IdNr." optional="optional">
				{(ids) => <InputText {...ids} placeholder="DE123456789" />}
			</Field>
			<Field
				label="E-Mail des Kunden"
				error="Das ist keine gültige E-Mail-Adresse"
				hint="Dorthin geht die Rechnung als PDF"
			>
				{(ids) => <InputText {...ids} type="email" defaultValue="anna@" />}
			</Field>
		</div>
	),
};

/** A group of controls named by the label: through the render value, or `useField` further down. */
const BankParts = () => {
	const field = useField();
	return (
		<fieldset aria-labelledby={field?.labelId} className="flex min-w-0 gap-2">
			<InputText aria-label="BIC" defaultValue="COBADEFFXXX" className="w-40" />
			<InputText aria-label="Kontonummer" defaultValue="532013000" />
		</fieldset>
	);
};

export const Group: Story = {
	render: () => (
		<div className="grid max-w-sm gap-5 p-4">
			<Field label="Telefon">
				{(_, { labelId }) => (
					<fieldset aria-labelledby={labelId} className="flex min-w-0 gap-2">
						<InputText
							aria-label="Vorwahl"
							defaultValue="0221"
							className="w-24"
						/>
						<InputText aria-label="Rufnummer" defaultValue="9876543" />
					</fieldset>
				)}
			</Field>
			<Field label="Bankverbindung" hint="Für Lastschriften">
				{() => <BankParts />}
			</Field>
		</div>
	),
};

/** A settings row: label and hint left, control right; stacked below `sm`. */
export const Horizontal: Story = {
	render: () => (
		<Card className="max-w-3xl">
			<CardContent className="grid gap-5">
				<Field
					orientation="horizontal"
					label="Zahlungsziel in Tagen"
					hint="Gilt für neue Rechnungen; bestehende bleiben unverändert"
				>
					{(ids) => (
						<InputText {...ids} defaultValue="14" inputMode="numeric" />
					)}
				</Field>
				<Field
					orientation="horizontal"
					label="Absender-Adresse"
					optional="optional"
					error="Pflichtfeld für den Versand"
				>
					{(ids) => <InputText {...ids} />}
				</Field>
			</CardContent>
		</Card>
	),
};

/** A long form: titled sections, fields side by side from `sm`. */
export const Sections: Story = {
	render: () => (
		<Card className="max-w-2xl">
			<CardHeader>
				<CardTitle>Neuer Kunde</CardTitle>
			</CardHeader>
			<CardContent className="grid gap-6">
				<FormSection
					title="Firma"
					description="So erscheint der Kunde auf der Rechnung"
				>
					<Field label="Name">
						{(ids) => (
							<InputText
								{...ids}
								defaultValue="Zahnärztliche Gemeinschaftspraxis Lüdke"
							/>
						)}
					</Field>
					<FieldRow>
						<Field label="Straße und Hausnummer">
							{(ids) => <InputText {...ids} defaultValue="Rübezahlweg 14" />}
						</Field>
						<FieldRow cols={2}>
							<Field label="PLZ">
								{(ids) => <InputText {...ids} defaultValue="50667" />}
							</Field>
							<Field label="Ort">
								{(ids) => <InputText {...ids} defaultValue="Köln" />}
							</Field>
						</FieldRow>
					</FieldRow>
				</FormSection>
				<FormSection title="Zahlung">
					<FieldRow cols={3}>
						<Field label="Zahlungsziel">
							{(ids) => <InputText {...ids} defaultValue="14 Tage" />}
						</Field>
						<Field label="Skonto" optional="optional">
							{(ids) => <InputText {...ids} />}
						</Field>
						<Field label="Währung">
							{(ids) => <InputText {...ids} defaultValue="EUR" />}
						</Field>
					</FieldRow>
				</FormSection>
			</CardContent>
		</Card>
	),
};
