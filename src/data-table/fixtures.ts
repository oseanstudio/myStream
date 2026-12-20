// Story data: German invoices, so the stories meet long names and comma decimals.
import { createElement } from "react";

export type Invoice = {
	id: string;
	number: string;
	customer: string;
	issued: string;
	due: string;
	amount: number;
	status: "paid" | "open" | "overdue" | "draft";
};

export const INVOICES: Invoice[] = [
	[
		"RE-2026-0042",
		"Müller & Söhne Gebäudereinigung GmbH",
		"2026-11-03",
		"2026-11-17",
		1428.0,
		"paid",
	],
	[
		"RE-2026-0043",
		"Bäckerei Schröder",
		"2026-11-05",
		"2026-11-19",
		86.9,
		"paid",
	],
	[
		"RE-2026-0044",
		"Ingenieurbüro Hoffmann-Weißenfels PartG mbB",
		"2026-11-10",
		"2026-11-24",
		12480.5,
		"overdue",
	],
	[
		"RE-2026-0045",
		"Stadtwerke Neustadt an der Weinstraße",
		"2026-11-12",
		"2026-12-12",
		3199.99,
		"open",
	],
	[
		"RE-2026-0046",
		"Dr. Anna Özdemir",
		"2026-11-18",
		"2026-12-02",
		540.0,
		"overdue",
	],
	[
		"RE-2026-0047",
		"Fahrradladen Kettenglück",
		"2026-11-21",
		"2026-12-05",
		219.0,
		"paid",
	],
	[
		"RE-2026-0048",
		"Verlag Grünewald & Partner",
		"2026-12-01",
		"2026-12-15",
		7350.0,
		"open",
	],
	[
		"RE-2026-0049",
		"Tischlerei Jörg Albrecht",
		"2026-12-03",
		"2026-12-17",
		982.4,
		"open",
	],
	[
		"RE-2026-0050",
		"Kita Sonnenschein e. V.",
		"2026-12-08",
		"2026-12-22",
		150.0,
		"draft",
	],
	[
		"RE-2026-0051",
		"Zahnärztliche Gemeinschaftspraxis Lüdke",
		"2026-12-10",
		"2026-12-24",
		2764.75,
		"open",
	],
	[
		"RE-2026-0052",
		"Autohaus Förster",
		"2026-12-12",
		"2026-12-26",
		18900.0,
		"open",
	],
	["RE-2026-0053", "Café Ägäis", "2026-12-15", "2026-12-29", 64.2, "draft"],
].map(([number, customer, issued, due, amount, status]) => ({
	id: String(number),
	number: String(number),
	customer: String(customer),
	issued: String(issued),
	due: String(due),
	amount: Number(amount),
	status: status as Invoice["status"],
}));

export const money = (n: number) =>
	new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR" }).format(
		n,
	);
export const day = (iso: string) =>
	new Intl.DateTimeFormat("de-DE", { dateStyle: "medium" }).format(
		new Date(iso),
	);

export const STATUS_LABEL: Record<Invoice["status"], string> = {
	paid: "Bezahlt",
	open: "Offen",
	overdue: "Überfällig",
	draft: "Entwurf",
};
export const STATUS_VARIANT = {
	paid: "success",
	open: "secondary",
	overdue: "error",
	draft: "outline",
} as const;

/** The caller's link element for `rowLink`; the table fills it with the first cell. */
export const invoiceLink = (r: Invoice) =>
	createElement("a", { href: `#${r.id}` });
