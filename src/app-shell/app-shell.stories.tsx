import type { Meta, StoryObj } from "@storybook/react-vite";
import {
	BarChart3,
	BookOpen,
	Clock,
	FileSignature,
	FileText,
	Landmark,
	LayoutDashboard,
	LogOut,
	Package,
	Percent,
	Receipt,
	Settings,
	Users,
	UsersRound,
} from "lucide-react";
import { useState } from "react";
import { Badge } from "../badge";
import { Button } from "../button";
import { Callout } from "../callout";
import { Card, CardContent } from "../card";
import { DataTable } from "../data-table";
import {
	day,
	INVOICES,
	invoiceLink,
	money,
	STATUS_LABEL,
	STATUS_VARIANT,
} from "../data-table/fixtures";
import { SearchField } from "../filter-bar";
import { PageHeader } from "../page-header";
import { AppFrame, AppShell, type NavEntry, type NavGroup } from "./index";

const meta: Meta<typeof AppShell> = {
	title: "app-shell/AppShell",
	component: AppShell,
	// The preview wraps stories in a padded Section; the shell fills the viewport itself.
	decorators: [
		(Story) => (
			<div className="-m-main">
				<Story />
			</div>
		),
	],
};

export default meta;

type Story = StoryObj<typeof AppShell>;

type Def = Omit<NavEntry, "active"> & { id: string };
const def = (e: Def) => e;

const GROUPS: { id: string; label?: string; entries: Def[] }[] = [
	{
		id: "main",
		entries: [
			def({
				id: "home",
				label: "Übersicht",
				hint: "Was heute ansteht",
				icon: LayoutDashboard,
				phone: true,
			}),
			def({
				id: "invoices",
				label: "Rechnungen",
				hint: "Schreiben, versenden, nachhalten",
				icon: FileText,
				phone: true,
				badge: (
					<Badge variant="error" size="sm">
						3
					</Badge>
				),
			}),
			def({
				id: "quotes",
				label: "Angebote",
				hint: "Was Kunden noch entscheiden müssen",
				icon: FileSignature,
			}),
		],
	},
	{
		id: "contacts",
		label: "Stammdaten",
		entries: [
			def({
				id: "customers",
				label: "Kunden",
				hint: "Wer bei dir bestellt",
				icon: Users,
				phone: true,
			}),
			def({
				id: "products",
				label: "Produkte",
				hint: "Leistungen und Preise",
				icon: Package,
			}),
		],
	},
	{
		id: "books",
		label: "Buchhaltung",
		entries: [
			def({
				id: "journal",
				label: "Buchungen",
				hint: "Jede Buchung mit Beleg",
				icon: BookOpen,
			}),
			def({
				id: "receipts",
				label: "Belege",
				hint: "Hochgeladen und zugeordnet",
				icon: Receipt,
				phone: true,
			}),
			def({
				id: "banking",
				label: "Bankkonten",
				hint: "Umsätze abgleichen",
				icon: Landmark,
			}),
			def({
				id: "vat",
				label: "Umsatzsteuer",
				hint: "Voranmeldung und Zahllast",
				icon: Percent,
			}),
		],
	},
	{
		id: "reports",
		label: "Auswertung",
		entries: [
			def({
				id: "reports",
				label: "Berichte",
				hint: "Einnahmen, Ausgaben, Gewinn",
				icon: BarChart3,
			}),
			def({
				id: "open",
				label: "Offene Posten",
				hint: "Wer noch zahlen muss",
				icon: Clock,
			}),
		],
	},
	{
		id: "admin",
		label: "Verwaltung",
		entries: [
			def({
				id: "settings",
				label: "Einstellungen",
				hint: "Firma, Nummernkreise, Vorlagen",
				icon: Settings,
			}),
			def({
				id: "team",
				label: "Team",
				hint: "Wer Zugriff hat",
				icon: UsersRound,
			}),
		],
	},
];

const labels = {
	navigation: "Hauptnavigation",
	more: "Mehr",
	close: "Schließen",
	skip: "Zum Inhalt springen",
};

const useNav = (start = "invoices") => {
	const [current, setCurrent] = useState(start);
	const nav: NavGroup[] = GROUPS.map((g) => ({
		...g,
		entries: g.entries.map((e) => ({ ...e, active: e.id === current })),
	}));
	const renderLink = (
		entry: NavEntry,
		props: {
			className: string;
			children: React.ReactNode;
			"aria-current"?: "page";
		},
	) => (
		<a
			href={`#${entry.id}`}
			onClick={(e) => {
				e.preventDefault();
				setCurrent(entry.id);
			}}
			{...props}
		/>
	);
	return { nav, renderLink };
};

const Brand = () => (
	<a href="#home" className="flex items-center gap-2 font-semibold">
		<span className="grid size-7 place-items-center rounded-md bg-primary text-primary-foreground">
			<Receipt className="size-4" aria-hidden />
		</span>
		<span className="sm:max-lg:hidden">Belegwerk</span>
	</a>
);

const User = () => (
	<div className="flex items-center gap-3 sm:max-lg:justify-center">
		<span
			aria-hidden
			className="grid size-9 shrink-0 place-items-center rounded-full bg-primary/15 font-semibold text-primary"
		>
			J
		</span>
		<span className="min-w-0 flex-1 sm:max-lg:hidden">
			<span className="block truncate text-sm font-medium">Jörg Albrecht</span>
			<span className="block truncate text-xs text-muted-foreground">
				Tischlerei Albrecht
			</span>
		</span>
		<Button
			variant="ghost"
			size="icon"
			aria-label="Abmelden"
			title="Abmelden"
			className="sm:max-lg:hidden"
		>
			<LogOut className="size-4" aria-hidden />
		</Button>
	</div>
);

const Page = () => (
	<div className="flex flex-col gap-card">
		<PageHeader
			title="Rechnungen"
			hint="Alle Rechnungen im Überblick: offen, überfällig und bezahlt"
			actions={<Button size="sm">Neue Rechnung</Button>}
		/>
		<Callout
			tone="warn"
			title="2 Rechnungen sind überfällig"
			action={
				<Button size="sm" variant="outline">
					Anzeigen
				</Button>
			}
		>
			Zusammen 13.020,50 € seit mehr als 7 Tagen offen
		</Callout>
		<Card>
			<CardContent flush>
				<DataTable
					label="Rechnungen"
					columns={[
						{
							id: "number",
							header: "Nummer",
							cell: (r) => (
								<span className="whitespace-nowrap font-medium">
									{r.number}
								</span>
							),
						},
						{
							id: "customer",
							header: "Kunde",
							cell: (r) => r.customer,
							wide: true,
						},
						{
							id: "due",
							header: "Fällig",
							cell: (r) => day(r.due),
							wide: "lg",
						},
						{
							id: "amount",
							header: "Betrag",
							cell: (r) => money(r.amount),
							numeric: true,
						},
						{
							id: "status",
							header: "Status",
							cell: (r) => (
								<Badge variant={STATUS_VARIANT[r.status]}>
									{STATUS_LABEL[r.status]}
								</Badge>
							),
						},
					]}
					rows={INVOICES}
					rowKey={(r) => r.id}
					empty="Keine Rechnungen"
					rowLink={invoiceLink}
					rowTone={(r) => (r.status === "overdue" ? "error" : "default")}
				/>
			</CardContent>
		</Card>
	</div>
);

/** Five groups; icon rail from `sm`, full sidebar from `lg`, bottom bar plus More on a phone. */
export const Default: Story = {
	render: () => {
		const { nav, renderLink } = useNav();
		return (
			<AppShell
				nav={nav}
				renderLink={renderLink}
				brand={<Brand />}
				footer={<User />}
				labels={labels}
				maxWidth="7xl"
			>
				<Page />
			</AppShell>
		);
	},
};

/** A `header` slot on top of the page: search beside the brand on a phone. */
export const WithSearchHeader: Story = {
	render: () => {
		const { nav, renderLink } = useNav("customers");
		const [q, setQ] = useState("");
		return (
			<AppShell
				nav={nav}
				renderLink={renderLink}
				brand={<Brand />}
				footer={<User />}
				header={
					<SearchField
						className="w-full sm:max-w-sm"
						value={q}
						onValueChange={setQ}
						labels={{ label: "Suchen", clear: "Suche leeren" }}
						placeholder="Rechnung suchen"
					/>
				}
				labels={labels}
			>
				<PageHeader
					title="Kunden"
					hint="Wer bei dir bestellt und was noch offen ist"
				/>
			</AppShell>
		);
	},
};

/** The frame of an app without a sidebar. */
export const Frame: Story = {
	render: () => (
		<AppFrame
			skip="Zum Inhalt springen"
			header={
				<a href="#home" className="flex items-center gap-2 font-semibold">
					<Receipt className="size-5" aria-hidden />
					Belegwerk
				</a>
			}
			footer={
				<nav
					aria-label="Rechtliches"
					className="flex gap-4 border-t pt-4 text-xs text-muted-foreground"
				>
					<a href="#impressum">Impressum</a>
					<a href="#datenschutz">Datenschutz</a>
				</nav>
			}
		>
			<PageHeader
				title="Anmelden"
				hint="Mit deinem unom account weitermachen"
			/>
		</AppFrame>
	),
};
