import type { Option } from "./popup";

/** Customers as an invoicing app lists them: the e-mail address is what tells two apart. */
export const CUSTOMERS: Option[] = [
	{
		value: "c-1001",
		label: "Müller & Söhne GmbH",
		description: "buchhaltung@mueller-soehne.example · Köln",
	},
	{
		value: "c-1002",
		label: "Ingenieurbüro Hoffmann-Weißenfels",
		description: "kontakt@hoffmann-weissenfels.example · Leipzig",
	},
	{
		value: "c-1003",
		label: "Zahnärztliche Gemeinschaftspraxis Lüdke",
		description: "praxis@luedke-zahn.example · Köln",
	},
	{
		value: "c-1004",
		label: "Bäckerei Schönfeld",
		description: "bestellung@schoenfeld-brot.example · Dresden",
	},
	{
		value: "c-1005",
		label: "Nordlicht Verlag",
		description: "rechnung@nordlicht-verlag.example · Hamburg",
	},
	{
		value: "c-1006",
		label: "Studio Sieben Architekten",
		description: "office@studio-sieben.example · Berlin",
	},
	{
		value: "c-1007",
		label: "Kühne Logistik AG",
		description: "ap@kuehne-logistik.example · Bremen",
	},
	{
		value: "c-1008",
		label: "Gärtnerei Grünewald",
		description: "mail@gaertnerei-gruenewald.example · Freiburg",
	},
	{
		value: "c-1009",
		label: "Schmidt Elektrotechnik",
		description: "info@schmidt-elektro.example · Stuttgart",
	},
	{
		value: "c-1010",
		label: "Anna Möller, Übersetzungen",
		description: "anna@moeller-uebersetzungen.example · Münster",
	},
	{
		value: "c-1011",
		label: "Brauerei Zum Löwen",
		description: "verwaltung@zum-loewen.example · Würzburg",
	},
	{
		value: "c-1012",
		label: "Fahrradwerkstatt Rückenwind",
		description: "hallo@rueckenwind-rad.example · Kiel",
	},
	{
		value: "c-1013",
		label: "Tierärztin Dr. Böhm",
		description: "praxis@dr-boehm-vet.example · Jena",
	},
	{
		value: "c-1014",
		label: "Weingut Sonnenhang",
		description: "wein@sonnenhang.example · Trier",
	},
	{
		value: "c-1015",
		label: "Otto Wagner Steuerberatung",
		description: "kanzlei@wagner-stb.example · Nürnberg",
	},
	{
		value: "c-1016",
		label: "Lichtblick Fotografie",
		description: "buchung@lichtblick-foto.example · Hannover",
	},
];

const wait = (ms: number, signal: AbortSignal) =>
	new Promise<void>((resolve, reject) => {
		const t = setTimeout(resolve, ms);
		signal.addEventListener("abort", () => {
			clearTimeout(t);
			reject(new DOMException("aborted", "AbortError"));
		});
	});

const norm = (s: string) =>
	s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

const find = (q: string, from: Option[] = CUSTOMERS) =>
	from
		.filter((o) =>
			norm(`${o.label} ${o.description ?? ""}`).includes(norm(q.trim())),
		)
		.slice(0, 8);

/** A server that answers in 300 ms and honours the abort signal. */
export const searchCustomers = async (q: string, signal: AbortSignal) => {
	await wait(300, signal);
	return find(q);
};

/**
 * A server that answers a one-letter query in 1.5 s and anything longer in 0.1 s, and ignores
 * the signal: a slow first answer must never land on top of a fast second one.
 */
export const searchOutOfOrder = (q: string) =>
	new Promise<Option[]>((resolve) =>
		setTimeout(() => resolve(find(q)), q.trim().length <= 1 ? 1500 : 100),
	);

/** Fails on its first call, then answers: for the error row and its retry. */
export const failingOnce = () => {
	let calls = 0;
	return async (q: string, signal: AbortSignal) => {
		await wait(250, signal);
		if (calls++ === 0) throw new Error("offline");
		return find(q);
	};
};

export const PAYMENT_TERMS: Option[] = [
	{ value: "0", label: "Sofort fällig" },
	{ value: "7", label: "7 Tage netto" },
	{ value: "14", label: "14 Tage netto" },
	{ value: "30", label: "30 Tage netto" },
	{
		value: "60",
		label: "60 Tage netto",
		disabled: true,
		description: "Nur mit Kreditprüfung",
	},
];

export const TAGS: Option[] = [
	{ value: "t1", label: "Stammkunde" },
	{ value: "t2", label: "Neukunde" },
	{ value: "t3", label: "Mahnung offen" },
	{ value: "t4", label: "Skonto" },
	{ value: "t5", label: "Rahmenvertrag" },
	{ value: "t6", label: "Öffentliche Hand" },
	{ value: "t7", label: "Ausland" },
	{ value: "t8", label: "Wiederkehrend" },
];

export const DE_LABELS = {
	listbox: "Kunden",
	loading: "Kunden werden gesucht",
	empty: "Kein Kunde gefunden",
	error: "Die Kunden ließen sich nicht laden",
	retry: "Erneut versuchen",
	create: (text: string) => `„${text}“ als neuen Kunden anlegen`,
};
