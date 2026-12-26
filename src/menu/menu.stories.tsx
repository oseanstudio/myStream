import type { Meta, StoryObj } from "@storybook/react-vite";
import {
	Archive,
	Copy,
	Image,
	Languages,
	Pencil,
	SunMoon,
	Trash2,
} from "lucide-react";
import { Direction } from "radix-ui";
import { type FC, useEffect, useState } from "react";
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
	MenuGroup,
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

const ProfileMenu: FC<{ name: string }> = ({ name }) => {
	const [theme, setTheme] = useState("dark");
	const [language, setLanguage] = useState("de");
	return (
		<Menu>
			<MenuTrigger asChild>
				<Button variant="outline">{name}</Button>
			</MenuTrigger>
			<MenuContent>
				<MenuItem>
					<Pencil aria-hidden /> Profil
				</MenuItem>
				<MenuChoice
					icon={<SunMoon aria-hidden />}
					label="Darstellung"
					tick="end"
					showValue={false}
					value={theme}
					onChange={setTheme}
					options={[
						{ value: "system", label: "Wie das System" },
						{ value: "light", label: "Hell" },
						{ value: "dark", label: "Dunkel" },
					]}
				/>
				<MenuChoice
					icon={<Languages aria-hidden />}
					label="Sprache"
					value={language}
					onChange={setLanguage}
					options={[
						{ value: "de", label: "Deutsch" },
						{ value: "ar", label: "العربية" },
					]}
				/>
				<MenuGroup label="Mit KI ergänzen">
					<MenuItem>
						<Image aria-hidden /> Bild
					</MenuItem>
					<MenuItem disabled>
						<Languages aria-hidden /> Übersetzung
					</MenuItem>
				</MenuGroup>
				<MenuItem destructive>
					<Trash2 aria-hidden /> Löschen
				</MenuItem>
			</MenuContent>
		</Menu>
	);
};

/** Entries with icons: a choice with its icon, the tick at the end, and a named group. */
export const WithIcons: Story = {
	render: () => (
		<div className="flex justify-end p-4">
			<ProfileMenu name="Ada Lovelace" />
		</div>
	),
};

/** The same menu where reading runs from right to left. */
export const RightToLeft: Story = {
	render: () => {
		// The menu's portal hangs on the body, so the page itself has to be right to left.
		useEffect(() => {
			document.documentElement.dir = "rtl";
			return () => document.documentElement.removeAttribute("dir");
		}, []);
		return (
			<Direction.Provider dir="rtl">
				<div className="flex justify-end p-4">
					<ProfileMenu name="آدا" />
				</div>
			</Direction.Provider>
		);
	},
};
