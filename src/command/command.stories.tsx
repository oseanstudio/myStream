import type { Meta, StoryObj } from "@storybook/react-vite";
import {
	FilePlus2,
	FileText,
	LayoutDashboard,
	Receipt,
	Settings,
	UserPlus,
	Users,
} from "lucide-react";
import { useState } from "react";
import { Button } from "../button";
import {
	type CommandGroupData,
	CommandPalette,
	useCommandShortcut,
	useShortcutLabel,
} from "./index";

const meta: Meta<typeof CommandPalette> = {
	title: "command/CommandPalette",
	component: CommandPalette,
};

export default meta;

type Story = StoryObj<typeof CommandPalette>;

const say = (what: string) => () => {
	console.info("command:", what);
};

const groupsDe: CommandGroupData[] = [
	{
		id: "pages",
		label: "Seiten",
		items: [
			{
				id: "dashboard",
				label: "Übersicht",
				icon: LayoutDashboard,
				keywords: ["Start", "Dashboard"],
				onSelect: say("dashboard"),
			},
			{
				id: "invoices",
				label: "Rechnungen",
				icon: FileText,
				shortcut: "G R",
				onSelect: say("invoices"),
			},
			{
				id: "customers",
				label: "Kunden",
				icon: Users,
				keywords: ["Adressen"],
				shortcut: "G K",
				onSelect: say("customers"),
			},
			{
				id: "expenses",
				label: "Ausgaben",
				icon: Receipt,
				keywords: ["Belege"],
				onSelect: say("expenses"),
			},
			{
				id: "settings",
				label: "Einstellungen",
				icon: Settings,
				onSelect: say("settings"),
			},
		],
	},
	{
		id: "actions",
		label: "Aktionen",
		items: [
			{
				id: "new-invoice",
				label: "Neue Rechnung",
				icon: FilePlus2,
				keywords: ["erstellen", "anlegen"],
				onSelect: say("new invoice"),
			},
			{
				id: "new-customer",
				label: "Neuer Kunde",
				icon: UserPlus,
				keywords: ["anlegen"],
				onSelect: say("new customer"),
			},
		],
	},
];

const INVOICES = [
	["RE-2026-0041", "Müller & Söhne GmbH", "12.480,50 €"],
	["RE-2026-0042", "Nordlicht Verlag", "1.904,00 €"],
	["RE-2026-0043", "Studio Sieben Architekten", "7.350,00 €"],
	["RE-2026-0044", "Ingenieurbüro Hoffmann-Weißenfels", "3.213,75 €"],
	["RE-2026-0045", "Bäckerei Schönfeld", "286,20 €"],
] as const;

/** What a server finds: invoices whose number or customer holds the text. */
const findInvoices = (query: string, signal: AbortSignal) =>
	new Promise<CommandGroupData[]>((resolve, reject) => {
		const t = setTimeout(() => {
			const q = query.toLowerCase();
			const hits = INVOICES.filter(([n, c]) =>
				`${n} ${c}`.toLowerCase().includes(q),
			);
			resolve(
				hits.length
					? [
							{
								id: "found-invoices",
								label: "Rechnungen",
								items: hits.map(([n, c, sum]) => ({
									id: n,
									label: `${n} · ${c}`,
									icon: FileText,
									shortcut: sum,
									onSelect: say(n),
								})),
							},
						]
					: [],
			);
		}, 350);
		signal.addEventListener("abort", () => {
			clearTimeout(t);
			reject(new DOMException("aborted", "AbortError"));
		});
	});

const labelsDe = {
	title: "Suche",
	description: "Seiten, Aktionen und Rechnungen finden",
	placeholder: "Wohin soll es gehen?",
	empty: "Nichts gefunden",
	loading: "Rechnungen werden gesucht",
	error: "Die Rechnungen ließen sich nicht durchsuchen",
};

/** ⌘K or Ctrl+K opens it; typing narrows the pages and actions, and from two letters on asks the server. */
export const Palette: Story = {
	render: () => {
		const [open, setOpen] = useState(false);
		useCommandShortcut(() => setOpen((o) => !o));
		const chord = useShortcutLabel();
		return (
			<div className="flex items-center gap-3 p-4">
				<Button variant="outline" onClick={() => setOpen(true)}>
					Suchen
					<span className="text-xs text-muted-foreground">{chord}</span>
				</Button>
				<CommandPalette
					open={open}
					onOpenChange={setOpen}
					groups={groupsDe}
					onSearch={findInvoices}
					labels={labelsDe}
					footer="Pfeiltasten wählen, Eingabe öffnet"
				/>
			</div>
		);
	},
};

/** Open from the start; type two letters, such as "mü", to see the server's group arrive. */
export const Open: Story = {
	render: () => {
		const [open, setOpen] = useState(true);
		return (
			<div className="p-4">
				<Button variant="outline" onClick={() => setOpen(true)}>
					Suchen
				</Button>
				<CommandPalette
					open={open}
					onOpenChange={setOpen}
					groups={groupsDe}
					onSearch={findInvoices}
					labels={labelsDe}
				/>
			</div>
		);
	},
};

/** Fixed items only, English: no `onSearch`, no footer. */
export const Plain: Story = {
	render: () => {
		const [open, setOpen] = useState(false);
		useCommandShortcut(() => setOpen((o) => !o));
		return (
			<div className="p-4">
				<Button variant="outline" onClick={() => setOpen(true)}>
					Search
				</Button>
				<CommandPalette
					open={open}
					onOpenChange={setOpen}
					groups={[
						{
							id: "go",
							label: "Go to",
							items: [
								{
									id: "a",
									label: "Invoices",
									icon: FileText,
									onSelect: say("a"),
								},
								{
									id: "b",
									label: "Customers",
									icon: Users,
									onSelect: say("b"),
								},
								{
									id: "c",
									label: "Settings",
									icon: Settings,
									onSelect: say("c"),
								},
							],
						},
					]}
					labels={{
						title: "Search",
						description: "Jump to a page",
						placeholder: "Where to?",
						empty: "Nothing found",
						loading: "Searching",
						error: "Couldn't search",
					}}
				/>
			</div>
		);
	},
};
