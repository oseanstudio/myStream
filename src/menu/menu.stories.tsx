import type { Meta, StoryObj } from "@storybook/react-vite";
import { Archive, Copy, Pencil, Trash2 } from "lucide-react";
import { useState } from "react";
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
import {
	Menu,
	MenuCheck,
	MenuChoice,
	MenuContent,
	MenuItem,
	MenuLabel,
	MenuSeparator,
	MenuTrigger,
	RowMenu,
} from "./index";

const meta: Meta<typeof RowMenu> = {
	title: "menu/Menu",
	component: RowMenu,
};

export default meta;

type Story = StoryObj<typeof RowMenu>;

/** The ⋯ button of a row: a separator, and the destructive item last. */
export const Row: Story = {
	render: () => (
		<div className="flex items-center gap-2 p-4">
			<span className="text-sm">RE-2026-0042 · Müller &amp; Söhne</span>
			<RowMenu label="Aktionen für RE-2026-0042">
				<MenuItem>
					<Pencil aria-hidden /> Bearbeiten
				</MenuItem>
				<MenuItem>
					<Copy aria-hidden /> Duplizieren
				</MenuItem>
				<MenuItem disabled>
					<Archive aria-hidden /> Archivieren
				</MenuItem>
				<MenuSeparator />
				<MenuItem destructive>
					<Trash2 aria-hidden /> Löschen
				</MenuItem>
			</RowMenu>
		</div>
	),
};

/** A label, a ticked setting that keeps the menu open, and a submenu of choices. */
export const Composed: Story = {
	render: () => {
		const [paid, setPaid] = useState(true);
		const [sort, setSort] = useState("due");
		return (
			<div className="p-4">
				<Menu>
					<MenuTrigger asChild>
						<Button variant="outline">Ansicht</Button>
					</MenuTrigger>
					<MenuContent align="start">
						<MenuLabel>Liste</MenuLabel>
						<MenuCheck checked={paid} onChange={setPaid}>
							Bezahlte anzeigen
						</MenuCheck>
						<MenuSeparator />
						<MenuChoice
							label="Sortierung"
							value={sort}
							onChange={setSort}
							options={[
								{ value: "due", label: "Fälligkeit" },
								{ value: "amount", label: "Betrag" },
								{ value: "customer", label: "Kunde" },
							]}
						/>
					</MenuContent>
				</Menu>
			</div>
		);
	},
};

/** The menu paints above the dialog that holds it (`z-110` over the dialog's `z-100`). */
export const InsideDialog: Story = {
	render: () => (
		<div className="p-4">
			<Dialog>
				<DialogTrigger asChild>
					<Button>Rechnung öffnen</Button>
				</DialogTrigger>
				<DialogContent className="max-w-md">
					<DialogHeader>
						<DialogTitle>RE-2026-0044</DialogTitle>
						<DialogDescription>
							Ingenieurbüro Hoffmann-Weißenfels · überfällig seit 12 Tagen
						</DialogDescription>
					</DialogHeader>
					<div className="flex items-center justify-between gap-2 text-sm">
						<span>12.480,50 €</span>
						<RowMenu label="Weitere Aktionen">
							<MenuItem>Mahnung senden</MenuItem>
							<MenuItem>Als bezahlt markieren</MenuItem>
							<MenuSeparator />
							<MenuItem destructive>Stornieren</MenuItem>
						</RowMenu>
					</div>
					<DialogFooter>
						<Button variant="outline">Schließen</Button>
					</DialogFooter>
				</DialogContent>
			</Dialog>
		</div>
	),
};
