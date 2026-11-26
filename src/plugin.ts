// The SteamGridDB source: covers, heroes and logos for every game in the library. It finds a game by
// the operator's pin, the entry's SteamGridDB id, its Steam appid, then a title search that takes
// the same name, else a related one, preferring games from a console's own years.
import {
	defineMetadataPlugin,
	type Image,
	type LibraryEntry,
	type Match,
} from "@punktfunk/plugin-kit/metadata";
import { Effect, Schema } from "effect";
import {
	type Failure,
	makeClient,
	type SgdbGame,
	type SgdbImage,
} from "./sgdb.js";

const Config = Schema.Struct({
	apiKey: Schema.String.annotate({
		title: "API key",
		description:
			"Free from steamgriddb.com: sign in, then Preferences → API. Nothing is looked up without one.",
	}).pipe(
		Schema.withDecodingDefaultKey(Effect.succeed(""), {
			encodingStrategy: "omit",
		}),
	),
});
type Config = typeof Config.Type;

/** Portrait capsules by preference; the first portrait grid otherwise. */
const PORTRAIT_SIZES: ReadonlyArray<readonly [number, number]> = [
	[600, 900],
	[660, 930],
	[342, 482],
];
const HEADER_SIZES: ReadonlyArray<readonly [number, number]> = [
	[920, 430],
	[460, 215],
];

const isPortrait = (i: SgdbImage) => i.height > i.width;
const isLandscape = (i: SgdbImage) => i.width > i.height;

/** The best grid of an orientation: a preferred size first, else the first of that shape. */
export const pickGrid = (
	grids: ReadonlyArray<SgdbImage>,
	shape: (i: SgdbImage) => boolean,
	sizes: ReadonlyArray<readonly [number, number]>,
): string | undefined => {
	const fitting = grids.filter((g) => g.url && shape(g));
	for (const [w, h] of sizes) {
		const exact = fitting.find((g) => g.width === w && g.height === h);
		if (exact) return exact.url;
	}
	return fitting[0]?.url;
};

const yearOf = (g: SgdbGame): number | undefined =>
	g.release_date ? new Date(g.release_date * 1000).getUTCFullYear() : undefined;

const labelOf = (g: SgdbGame): string => {
	const year = yearOf(g);
	return year ? `${g.name} (${year})` : g.name;
};

/** Lower case without accents or apostrophes: "Pokémon" is "pokemon", "Bowser's" is "bowsers". */
const normalize = (s: string): string =>
	s
		.normalize("NFD")
		.replace(/\p{M}/gu, "")
		.toLowerCase()
		.replace(/['’]/g, "")
		.replace(/[^a-z0-9]+/g, " ")
		.trim();

/** "LocoRoco" and "Loco Roco" are one name. */
const squash = (s: string): string => normalize(s).replace(/ /g, "");

/** The first number in a name, a sequel's: "2" in "Ratchet & Clank 2", not the '98 of an edition. */
const sequelNumber = (s: string): string | undefined =>
	normalize(s.replace(/['’]\d\d\b/g, ""))
		.split(" ")
		.find((w) => /^\d+$/.test(w) || /^(ii|iii|iv|vi|vii|viii|ix)$/.test(w));

/**
 * One name holds every word of the other ("SpikeOut" and "Spikeout: Final Edition"), and both
 * carry the same sequel number, so "Ratchet & Clank" is not "Ratchet & Clank 2".
 */
const related = (a: string, b: string): boolean => {
	const wa = new Set(normalize(a).split(" "));
	const wb = new Set(normalize(b).split(" "));
	const holds =
		[...wa].every((w) => wb.has(w)) || [...wb].every((w) => wa.has(w));
	return holds && sequelNumber(a) === sequelNumber(b);
};

/** First and last year of new games (9999: still getting them), by an entry's platform name. */
const CONSOLE_YEARS: ReadonlyArray<readonly [number, number, ...string[]]> = [
	[1983, 1995, "nes", "nintendo entertainment system"],
	[1990, 2000, "snes", "super nintendo"],
	[1996, 2002, "n64", "nintendo 64"],
	[2001, 2007, "gamecube"],
	[2006, 2019, "wii"],
	[2012, 2019, "wii u"],
	[2017, 9999, "switch", "nintendo switch"],
	[2025, 9999, "switch 2", "nintendo switch 2"],
	[1989, 2002, "game boy"],
	[1998, 2003, "gbc", "game boy color"],
	[2001, 2008, "gba", "game boy advance"],
	[2004, 2015, "ds", "nintendo ds"],
	[2011, 2020, "3ds", "nintendo 3ds"],
	[1994, 2006, "ps1", "playstation"],
	[2000, 2013, "ps2", "playstation 2"],
	[2006, 2019, "ps3", "playstation 3"],
	[2013, 9999, "ps4", "playstation 4"],
	[2004, 2014, "psp", "playstation portable"],
	[2011, 2020, "vita", "playstation vita"],
	[1988, 1998, "genesis", "mega drive / genesis"],
	[1994, 2000, "saturn"],
	[1998, 2007, "dreamcast"],
	[2001, 2008, "xbox"],
	[2005, 2016, "xbox 360"],
];
const yearsByName = new Map(
	CONSOLE_YEARS.flatMap(([first, last, ...names]) =>
		names.map((n) => [n, [first, last] as const]),
	),
);

/** The console years of an entry's platform, if it is a console this table knows. */
export const consoleYears = (
	e: LibraryEntry,
): readonly [number, number] | undefined =>
	e.platform ? yearsByName.get(e.platform.toLowerCase()) : undefined;

/** The hits the console was alive for, else all: a port often keeps its original's older date. */
const fitting = (
	hits: ReadonlyArray<SgdbGame>,
	years: readonly [number, number] | undefined,
): ReadonlyArray<SgdbGame> => {
	if (!years) return hits;
	const inside = hits.filter((h) => {
		const y = yearOf(h);
		return y !== undefined && y >= years[0] && y <= years[1];
	});
	return inside.length > 0 ? inside : hits;
};

/**
 * Among search hits: the same name first, then the first related one in the search's order, the
 * entry's year deciding within either. A hit that only shares a word ("Disney", "Start") is another
 * game, and no cover beats its cover. On a console, hits from its years come first, and of two
 * games with one name the earlier wins: a remake that reuses the name comes later.
 */
export const bestHit = (
	hits: ReadonlyArray<SgdbGame>,
	title: string,
	year: number | null | undefined,
	years?: readonly [number, number],
): SgdbGame | undefined => {
	const earliest = (a: SgdbGame, b: SgdbGame) =>
		(yearOf(a) ?? Infinity) - (yearOf(b) ?? Infinity);
	const named = fitting(
		hits.filter((h) => squash(h.name) === squash(title)),
		years,
	);
	const same = years ? [...named].sort(earliest) : named;
	const pool =
		same.length > 0
			? same
			: fitting(
					hits.filter((h) => related(h.name, title)),
					years,
				);
	return (
		(year != null ? pool.find((h) => yearOf(h) === year) : undefined) ?? pool[0]
	);
};

/** A Steam game's appid: its `ids`, else a `steam:<appid>` id. A 64-bit shortcut id is no store app. */
export const steamAppid = (e: LibraryEntry): string | undefined => {
	if (e.ids?.steam) return e.ids.steam;
	const m = /^steam:(\d{1,10})$/.exec(e.id);
	return m?.[1] && Number(m[1]) < 2 ** 32 ? m[1] : undefined;
};

const toMatch = (g: SgdbGame): Match => ({
	key: String(g.id),
	label: labelOf(g),
});

const toImage = (i: SgdbImage): Image => ({
	url: i.url,
	...(i.thumb ? { thumb: i.thumb } : {}),
	label: `${i.width}×${i.height}${i.style ? ` · ${i.style}` : ""}`,
	width: i.width,
	height: i.height,
});

const client = (cfg: Config) => makeClient(cfg.apiKey.trim());

/** Hero and logo are extras: a transient error there must not cost the covers. */
const extra = (eff: Effect.Effect<SgdbImage[], Failure>) =>
	eff.pipe(Effect.catchTag("SgdbError", () => Effect.succeed<SgdbImage[]>([])));

export const plugin = defineMetadataPlugin({
	name: "steamgriddb",
	title: "SteamGridDB",
	configSchema: Config,
	matching: "search",
	// 3: console years and sequel numbers, so verdicts made before them re-resolve.
	matcherVersion: 3,
	offers: { art: ["portrait", "header", "hero", "logo"] },
	notReady: (cfg) =>
		cfg.apiKey.trim()
			? undefined
			: "Add a SteamGridDB API key in this source's settings.",
	match: (entry, cfg, pin) =>
		Effect.gen(function* () {
			const sgdb = client(cfg);
			const known = pin ?? entry.ids?.sgdb;
			if (known) {
				const g = yield* sgdb.game(known);
				return g ? toMatch(g) : null;
			}
			const appid = steamAppid(entry);
			if (appid) {
				const g = yield* sgdb.gameBySteam(appid);
				if (g) return toMatch(g);
			}
			const hits = yield* sgdb.search(entry.title);
			const hit = bestHit(
				hits,
				entry.title,
				entry.release_year,
				consoleYears(entry),
			);
			return hit ? toMatch(hit) : null;
		}),
	fetch: (match, _entry, cfg) =>
		Effect.gen(function* () {
			const sgdb = client(cfg);
			const [grids, heroes, logos] = yield* Effect.all(
				[
					sgdb.grids(match.key),
					extra(sgdb.heroes(match.key)),
					extra(sgdb.logos(match.key)),
				],
				{ concurrency: 3 },
			);
			return {
				art: {
					portrait: pickGrid(grids, isPortrait, PORTRAIT_SIZES),
					header: pickGrid(grids, isLandscape, HEADER_SIZES),
					hero: heroes[0]?.url,
					logo: logos[0]?.url,
				},
			};
		}),
	search: (term, _entry, cfg) =>
		client(cfg)
			.search(term)
			.pipe(
				Effect.map((hits) =>
					hits.slice(0, 20).map((g) => ({
						key: String(g.id),
						label: labelOf(g),
						thumb: null,
					})),
				),
			),
	images: (match, kind, cfg) => {
		const sgdb = client(cfg);
		const all =
			kind === "hero"
				? sgdb.heroes(match.key)
				: kind === "logo"
					? sgdb.logos(match.key)
					: sgdb
							.grids(match.key)
							.pipe(
								Effect.map((g) =>
									g.filter(kind === "portrait" ? isPortrait : isLandscape),
								),
							);
		return all.pipe(Effect.map((list) => list.map(toImage)));
	},
});
