import type { Meta, StoryObj } from "@storybook/react-vite";
import { Check, Pencil, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";
import { Badge } from "../badge";
import { Button } from "../button";
import { Card, CardContent } from "../card";
import { MenuItem, MenuSeparator, RowMenu } from "../menu";
import { Pagination } from "../pagination";
import {
	day,
	INVOICES,
	type Invoice,
	invoiceLink,
	money,
	STATUS_LABEL,
	STATUS_VARIANT,
} from "./fixtures";
import { DataTable, type DataTableColumn, type DataTableSort } from "./index";

const meta: Meta<typeof DataTable> = {
	title: "data-table/DataTable",
	component: DataTable,
};

export default meta;

type Story = StoryObj<typeof DataTable>;

const total = INVOICES.reduce((sum, i) => sum + i.amount, 0);

const columns = (
	footer = false,
	statusWide = false,
): DataTableColumn<Invoice>[] => [
	{
		id: "number",
		header: "Nummer",
		cell: (r) => (
			<span className="whitespace-nowrap font-medium">{r.number}</span>
		),
		sortable: true,
		footer: footer ? `${INVOICES.length} Rechnungen` : undefined,
	},
	{
		id: "customer",
		header: "Kunde",
		cell: (r) => r.customer,
		sortable: true,
		wide: true,
	},
	{ id: "issued", header: "Datum", cell: (r) => day(r.issued), wide: "lg" },
	{
		id: "due",
		header: "Fällig",
		cell: (r) => day(r.due),
		sortable: true,
		wide: "lg",
	},
	{
		id: "amount",
		header: "Betrag",
		cell: (r) => money(r.amount),
		numeric: true,
		sortable: true,
		footer: footer ? money(total) : undefined,
	},
	{
		id: "status",
		header: "Status",
		// With a checkbox and actions beside number and amount, a phone has no room for it.
		wide: statusWide,
		cell: (r) => (
			<Badge variant={STATUS_VARIANT[r.status]}>{STATUS_LABEL[r.status]}</Badge>
		),
	},
];

const sortRows = (rows: Invoice[], sort: DataTableSort | null) => {
	if (!sort) return rows;
	const key = sort.id as keyof Invoice;
	const sign = sort.dir === "asc" ? 1 : -1;
	return [...rows].sort((a, b) => {
		const x = a[key];
		const y = b[key];
		return (x < y ? -1 : x > y ? 1 : 0) * sign;
	});
};

const labels = {
	selectAll: "Alle Rechnungen auf dieser Seite auswählen",
	selectRow: (r: Invoice) => `Rechnung ${r.number} auswählen`,
	selected: (n: number) => (n === 1 ? "1 ausgewählt" : `${n} ausgewählt`),
	clearSelection: "Auswahl aufheben",
	actions: "Aktionen",
};

const rowMenu = (r: Invoice, busy: boolean) => (
	<RowMenu label={`Aktionen für ${r.number}`} disabled={busy}>
		<MenuItem>
			<Pencil aria-hidden /> Bearbeiten
		</MenuItem>
		<MenuItem>
			<Check aria-hidden /> Als bezahlt markieren
		</MenuItem>
		<MenuSeparator />
		<MenuItem destructive>
			<Trash2 aria-hidden /> Löschen
		</MenuItem>
	</RowMenu>
);

/** Sorting is the caller's: the header asks, the story sorts. Asc → desc → none. */
export const Sortable: Story = {
	render: () => {
		const [sort, setSort] = useState<DataTableSort | null>({
			id: "due",
			dir: "asc",
		});
		const rows = useMemo(() => sortRows(INVOICES, sort), [sort]);
		return (
			<Card>
				<CardContent flush>
					<DataTable
						label="Rechnungen"
						columns={columns()}
						rows={rows}
						rowKey={(r) => r.id}
						empty="Keine Rechnungen"
						sort={sort}
						onSort={setSort}
						rowTone={(r) => (r.status === "overdue" ? "error" : "default")}
						rowLink={invoiceLink}
						actions={(r, { busy }) => rowMenu(r, busy)}
						labels={{ actions: "Aktionen" }}
					/>
				</CardContent>
			</Card>
		);
	},
};

/** Checkboxes, Shift-click for a range, and a bar that takes over the header while rows are picked. */
export const SelectableWithBulkBar: Story = {
	render: () => {
		const [selected, setSelected] = useState<ReadonlySet<string>>(
			new Set(["RE-2026-0044"]),
		);
		const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());
		return (
			<Card>
				<CardContent flush>
					<DataTable
						label="Rechnungen"
						columns={columns(false, true)}
						rows={INVOICES}
						rowKey={(r) => r.id}
						empty="Keine Rechnungen"
						selected={selected}
						onSelectedChange={setSelected}
						busyKeys={busy}
						labels={labels}
						rowLink={invoiceLink}
						rowTone={(r) => (r.status === "overdue" ? "warn" : "default")}
						actions={(r, { busy }) => rowMenu(r, busy)}
						bulk={(keys) => (
							<>
								<Button
									size="sm"
									variant="outline"
									onClick={() => {
										setBusy(new Set(keys));
										setTimeout(() => setBusy(new Set()), 1500);
									}}
								>
									Mahnen
								</Button>
								<Button size="sm" variant="outline">
									Exportieren
								</Button>
							</>
						)}
					/>
				</CardContent>
			</Card>
		);
	},
};

/** The totals row comes from the columns' `footer`. Sticky header under a 0 offset. */
export const WithTotalsFooter: Story = {
	render: () => (
		<Card>
			<CardContent flush>
				<DataTable
					label="Rechnungen"
					columns={columns(true)}
					rows={INVOICES}
					rowKey={(r) => r.id}
					empty="Keine Rechnungen"
					stickyHeader
				/>
			</CardContent>
		</Card>
	),
};

/** Server paging: the table under a `Pagination`, rows changing in place. */
export const Paged: Story = {
	render: () => {
		const [page, setPage] = useState(1);
		const [pageSize, setPageSize] = useState(5);
		const rows = INVOICES.slice((page - 1) * pageSize, page * pageSize);
		return (
			<Card>
				<CardContent flush>
					<DataTable
						label="Rechnungen"
						columns={columns()}
						rows={rows}
						rowKey={(r) => r.id}
						empty="Keine Rechnungen"
						viewKey="alle"
					/>
					<Pagination
						className="p-padding-card"
						page={page}
						pageSize={pageSize}
						total={INVOICES.length}
						onPage={setPage}
						pageSizes={[5, 10, 25]}
						onPageSize={(n) => {
							setPageSize(n);
							setPage(1);
						}}
						labels={{
							label: "Seiten",
							range: ({ from, to, total }) => `${from}–${to} von ${total}`,
							previous: "Vorherige Seite",
							next: "Nächste Seite",
							pageSize: "Zeilen pro Seite",
						}}
					/>
				</CardContent>
			</Card>
		);
	},
};

/** No rows: one muted line, no table. */
export const Empty: Story = {
	render: () => (
		<Card>
			<CardContent flush>
				<DataTable
					columns={columns()}
					rows={[]}
					rowKey={(r: Invoice) => r.id}
					empty="Noch keine Rechnungen. Lege die erste an, sobald ein Kunde etwas bestellt hat"
				/>
			</CardContent>
		</Card>
	),
};

/** At 400 px the wide columns fold under the number; nothing scrolls sideways. */
export const Phone: Story = {
	globals: { viewport: { value: "mobile1", isRotated: false } },
	render: () => {
		const [selected, setSelected] = useState<ReadonlySet<string>>(
			new Set(["RE-2026-0043", "RE-2026-0044"]),
		);
		return (
			<div className="px-4">
				<Card>
					<CardContent flush>
						<DataTable
							label="Rechnungen"
							columns={columns(true, true)}
							rows={INVOICES}
							rowKey={(r) => r.id}
							empty="Keine Rechnungen"
							selected={selected}
							onSelectedChange={setSelected}
							labels={labels}
							rowLink={invoiceLink}
							rowTone={(r) => (r.status === "overdue" ? "error" : "default")}
							actions={(r, { busy }) => rowMenu(r, busy)}
							bulk={() => (
								<Button size="sm" variant="outline">
									Exportieren
								</Button>
							)}
						/>
					</CardContent>
				</Card>
			</div>
		);
	},
};

type Customer = {
	id: string;
	name: string;
	contact: string;
	city: string;
	group: "vip" | "regular" | "none";
	note: string;
};

const CUSTOMERS: Customer[] = [
	{
		id: "k1",
		name: "Müller & Söhne Gebäudereinigung GmbH",
		contact: "Heike Müller",
		city: "Köln",
		group: "vip",
		note: "Zahlt immer pünktlich, wünscht die Rechnung als PDF an buchhaltung@mueller-soehne.example und zusätzlich per Post",
	},
	{
		id: "k2",
		name: "Bäckerei Schröder",
		contact: "Jonas Schröder",
		city: "",
		group: "regular",
		note: "Kein Sitz in Deutschland eingetragen",
	},
	{
		id: "k3",
		name: "Ingenieurbüro Hoffmann-Weißenfels",
		contact: "Dr. Anna Hoffmann",
		city: "—",
		group: "none",
		note: "Rahmenvertrag bis Ende 2027, Abrechnung monatlich nach Aufwand, Stundensatz 120,00 Euro netto",
	},
	{
		id: "k4",
		name: "Stadtwerke Neustadt",
		contact: "Sabine Koch",
		city: "Neustadt an der Weinstraße",
		group: "none",
		note: "Bestellnummer auf jeder Rechnung angeben",
	},
	{
		id: "k5",
		name: "Café Ägäis",
		contact: "Nikos Papadakis",
		city: "Dresden",
		group: "regular",
		note: "",
	},
];

const GROUP: Record<Customer["group"], string> = {
	vip: "Stammkunde",
	regular: "Kunde",
	none: "Keine",
};

const customerColumns: DataTableColumn<Customer>[] = [
	{
		id: "name",
		header: "Kunde",
		cell: (r) => <span className="font-medium">{r.name}</span>,
	},
	// From `md` only: on a phone it is dropped, not folded.
	{
		id: "contact",
		header: "Ansprechperson",
		cell: (r) => r.contact,
		phone: "hide",
	},
	// Folds under the name on a phone, unless the row has no city.
	{ id: "city", header: "Ort", cell: (r) => r.city, wide: true },
	// The cell shows a badge even for "none"; `isEmpty` says that is no group.
	{
		id: "group",
		header: "Gruppe",
		cell: (r) => <Badge variant="outline">{GROUP[r.group]}</Badge>,
		isEmpty: (r) => r.group === "none",
		wide: true,
	},
	// One line from `lg`, the whole text in its title; hidden below.
	{
		id: "note",
		header: "Notiz",
		cell: (r) => r.note,
		wide: "lg",
		phone: "hide",
		truncate: true,
		width: "28%",
	},
];

/**
 * Phone columns: Ansprechperson is hidden below `md`, an empty city or group leaves no line
 * under the name, and Notiz is one cut line with its text in the title.
 */
export const PhoneColumns: Story = {
	render: () => (
		<Card className="max-w-6xl">
			<CardContent flush>
				<DataTable
					label="Kunden"
					columns={customerColumns}
					rows={CUSTOMERS}
					rowKey={(r: Customer) => r.id}
					empty="Keine Kunden"
				/>
			</CardContent>
		</Card>
	),
};
