// Details from libretro-database: developer, publisher, genres, year, players and the ESRB rating,
// keyed by the No-Intro name, one `.dat` per attribute per system. A system's files are read once
// and kept.
//
// Folder-shaped platforms (PS3, Wii U, Vita, Xbox 360) have no dat, and no attribute carries a
// description, so neither comes from here.
import * as fs from "node:fs";
import * as nodePath from "node:path";
import type { AgeRating } from "@punktfunk/plugin-kit";
import type { NoIntroName } from "./titles.js";

export interface TitleMeta {
	developer?: string;
	publisher?: string;
	genres?: string[];
	release_year?: number;
	players?: number;
	age_ratings?: AgeRating[];
}

/** Attribute directories, and the key each uses inside its file (`maxusers/` holds `users N`). */
const ATTRIBUTES = [
	{ dir: "developer", key: "developer" },
	{ dir: "publisher", key: "publisher" },
	{ dir: "genre", key: "genre" },
	{ dir: "releaseyear", key: "releaseyear" },
	{ dir: "maxusers", key: "users" },
	{ dir: "esrb", key: "esrb_rating" },
] as const;
type AttrDir = (typeof ATTRIBUTES)[number]["dir"];

/** Where the thumbnails repo and the metadata repo spell a system differently. */
const SYSTEM_ALIASES: Record<string, string> = {
	"Sinclair - ZX Spectrum": "Sinclair - ZX Spectrum +3",
	"Microsoft - MSX2": "Microsoft - MSX 2",
};

const BASE =
	"https://raw.githubusercontent.com/libretro/libretro-database/master/metadat";
const TTL_MS = 30 * 24 * 3600_000;
const TIMEOUT_MS = 15_000;

/** One attribute file's text, `null` when the system has none. Throws when the answer is unknown. */
export type DatFetcher = (
	dir: AttrDir,
	system: string,
) => Promise<string | null>;

/** Values are quoted strings, or bare numbers for `users`. */
export const parseDat = (text: string, key: string): Map<string, string> => {
	const out = new Map<string, string>();
	const valueRe = new RegExp(`(?:^|\\s)${key}\\s+(?:"([^"]*)"|([^\\s)"]+))`);
	for (const block of text.split(/\bgame\s*\(/g).slice(1)) {
		const name = /(?:^|\s)comment\s+"([^"]*)"/.exec(block)?.[1];
		if (!name) continue;
		const m = valueRe.exec(block);
		const value = (m?.[1] ?? m?.[2] ?? "").trim();
		if (value) out.set(name, value);
	}
	return out;
};

/**
 * Dat files cached under `dir` for 30 days. A 404 is a definite `null`; any other failure serves
 * a stale copy, or throws when there is none, so the lookup is retried rather than cached as empty.
 */
export const diskDatFetcher =
	(dir: string, fetchImpl: typeof fetch = fetch): DatFetcher =>
	async (attr, system) => {
		const file = nodePath.join(dir, attr, `${system}.dat`);
		try {
			if (Date.now() - fs.statSync(file).mtimeMs < TTL_MS) {
				return fs.readFileSync(file, "utf8");
			}
		} catch {
			// not cached yet
		}
		try {
			const res = await fetchImpl(
				`${BASE}/${attr}/${encodeURIComponent(system)}.dat`,
				{ redirect: "manual", signal: AbortSignal.timeout(TIMEOUT_MS) },
			);
			if (res.status === 404) return null;
			if (!res.ok) throw new Error(`HTTP ${res.status}`);
			const text = await res.text();
			fs.mkdirSync(nodePath.dirname(file), { recursive: true });
			fs.writeFileSync(file, text);
			return text;
		} catch (e) {
			try {
				return fs.readFileSync(file, "utf8");
			} catch {
				throw e;
			}
		}
	};

const splitGenres = (value: string): string[] =>
	value
		.split(/[,/]/)
		.map((g) => g.trim())
		.filter(Boolean);

/** The ESRB's own letters; `KA` is what it called `E` before 1998. */
const ESRB: Readonly<Record<string, AgeRating>> = {
	KA: "ESRB E",
	E: "ESRB E",
	"E10+": "ESRB E10+",
	T: "ESRB T",
	M: "ESRB M",
	AO: "ESRB AO",
};

export class LibretroDb {
	/** system → attribute → (name → value); `null` for a system with no dats. In flight shared. */
	private readonly indexes = new Map<
		string,
		Promise<Map<AttrDir, Map<string, string>> | null>
	>();

	constructor(private readonly fetchDat: DatFetcher) {}

	private indexFor(system: string) {
		let index = this.indexes.get(system);
		if (!index) {
			index = this.build(system);
			this.indexes.set(system, index);
			// A failed build is asked again next time, not remembered.
			index.catch(() => this.indexes.delete(system));
		}
		return index;
	}

	private async build(system: string) {
		const resolved = SYSTEM_ALIASES[system] ?? system;
		const built = new Map<AttrDir, Map<string, string>>();
		for (const { dir, key } of ATTRIBUTES) {
			const text = await this.fetchDat(dir, resolved);
			if (text !== null) built.set(dir, parseDat(text, key));
		}
		return built.size > 0 ? built : null;
	}

	/** Details for one title: the exact name, then `<base> (<region>)`, then the base title. */
	async lookup(system: string, name: NoIntroName): Promise<TitleMeta | null> {
		const index = await this.indexFor(system);
		if (!index) return null;
		const names = [
			name.full,
			...(name.region ? [`${name.base} (${name.region})`] : []),
			name.base,
		];
		const pick = (dir: AttrDir): string | undefined => {
			const table = index.get(dir);
			for (const n of names) {
				const hit = table?.get(n);
				if (hit !== undefined) return hit;
			}
			return undefined;
		};
		const meta: TitleMeta = {};
		const developer = pick("developer");
		if (developer) meta.developer = developer;
		const publisher = pick("publisher");
		if (publisher) meta.publisher = publisher;
		const genres = splitGenres(pick("genre") ?? "");
		if (genres.length > 0) meta.genres = genres;
		// A stray `0` or a full date in a dat would otherwise show as a nonsense year.
		const year = Number.parseInt(pick("releaseyear") ?? "", 10);
		if (year >= 1970 && year <= 2100) meta.release_year = year;
		const players = Number.parseInt(pick("maxusers") ?? "", 10);
		if (players > 0 && players <= 255) meta.players = players;
		const esrb = ESRB[pick("esrb") ?? ""];
		if (esrb) meta.age_ratings = [esrb];
		return Object.keys(meta).length > 0 ? meta : null;
	}
}
