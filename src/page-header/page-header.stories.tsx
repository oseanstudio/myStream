import type { Meta, StoryObj } from "@storybook/react-vite";
import { Badge } from "../badge";
import { Button } from "../button";
import { PageHeader } from "./index";

const meta: Meta<typeof PageHeader> = {
	title: "page-header/PageHeader",
	component: PageHeader,
};

export default meta;

type Story = StoryObj<typeof PageHeader>;

export const Default: Story = {
	render: () => (
		<div className="flex flex-col gap-card">
			<PageHeader
				title="Rechnungen"
				hint="Alle Rechnungen im Überblick: offen, überfällig und bezahlt"
				actions={
					<>
						<Button variant="outline" size="sm">
							Exportieren
						</Button>
						<Button size="sm">Neue Rechnung</Button>
					</>
				}
			/>
		</div>
	),
};

/** A document page: the way back above the title, its status beside it. */
export const WithBackAndMeta: Story = {
	render: () => (
		<div className="flex flex-col gap-card">
			<PageHeader
				back={<a href="#rechnungen">Rechnungen</a>}
				title="RE-2026-0044"
				meta={<Badge variant="error">Überfällig</Badge>}
				hint="Ingenieurbüro Hoffmann-Weißenfels PartG mbB, fällig am 24.11.2026"
				actions={
					<>
						<Button variant="outline" size="sm">
							Mahnung senden
						</Button>
						<Button size="sm">Als bezahlt markieren</Button>
					</>
				}
			/>
		</div>
	),
};

export const TitleOnly: Story = {
	render: () => <PageHeader title="Einstellungen" />,
};

/** Drawn at once: the server's HTML shows the title before any script runs. */
export const NoEntrance: Story = {
	render: () => (
		<PageHeader
			entrance={false}
			title="Ideen"
			hint="Was als Nächstes kommen soll, nach Stimmen sortiert"
		/>
	),
};

/** On a phone the actions wrap under the title. */
export const ManyActions: Story = {
	render: () => (
		<PageHeader
			title="Kundschaft"
			hint="Wer Rechnungen bekommt"
			actions={
				<>
					<Button variant="ghost">Papierkorb</Button>
					<Button variant="outline">Importieren</Button>
					<Button variant="outline">Exportieren</Button>
					<Button>Neuer Eintrag</Button>
				</>
			}
		/>
	),
};
