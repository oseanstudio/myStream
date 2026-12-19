import type { Meta, StoryObj } from "@storybook/react-vite";
import { Button } from "../button";
import { Callout } from "./index";

const meta: Meta<typeof Callout> = {
	title: "callout/Callout",
	component: Callout,
};

export default meta;

type Story = StoryObj<typeof Callout>;

/** Each tone: border and tint from the meaning tokens, legible in both schemes. */
export const Tones: Story = {
	render: () => (
		<div className="flex max-w-2xl flex-col gap-3 p-4">
			<Callout tone="info" title="Nummernkreis geändert">
				Neue Rechnungen beginnen ab Januar bei RE-2027-0001
			</Callout>
			<Callout tone="success" title="Voranmeldung übermittelt">
				Die Umsatzsteuer für November ist beim Finanzamt eingegangen
			</Callout>
			<Callout
				tone="warn"
				title="2 Rechnungen sind überfällig"
				action={
					<Button size="sm" variant="outline">
						Mahnungen ansehen
					</Button>
				}
			>
				Zusammen 13.020,50 € seit mehr als 7 Tagen offen
			</Callout>
			<Callout
				tone="error"
				title="Der Bankabgleich ist fehlgeschlagen"
				action={
					<Button size="sm" variant="outline">
						Erneut versuchen
					</Button>
				}
			>
				Die Verbindung zur Sparkasse Köln-Bonn wurde abgelehnt. Prüfe die
				Freigabe in deinem Online-Banking
			</Callout>
			<Callout tone="info">Nur ein Satz ohne Titel</Callout>
		</div>
	),
};
