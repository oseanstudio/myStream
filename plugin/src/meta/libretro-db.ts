// Descriptive metadata from libretro-database — the keyless source for the host's `GameMeta`
// fields the plugin was leaving empty (developer, publisher, genres, release year, players).
//
// Why this source: it is keyed by the **No-Intro name**, which is exactly the string the title
// parser already produces for art matching, and its per-system files are named by the same
// `libretroSystem` a Platform already carries for thumbnails. So the join costs nothing new — no API
// key, no account, no second identity to maintain.
//
// Shape on the wire (one file per ATTRIBUTE per system, not one file with everything):
//
//     metadat/developer/Nintendo - Super Nintendo Entertainment System.dat
//     game (
//       comment "Chrono Trigger (USA)"     ← the key
//       developer "Square"                 ← the value
//       rom ( crc F2EE11F9 )
//     )
//
// Coverage is the classic/libretro catalogue — 52 systems, essentially everything cartridge- and
// disc-era. The modern folder-shaped platforms (PS3, Wii U, Vita, Xbox 360) have no dat at all, and
// `description` exists in no attribute directory, so neither is populated from here; entries still
// get platform, region and detect hints. That is a real limit, not an oversight.

import type { ParsedTitle } from "../domain/titles.js";

/** The subset of the host's `GameMeta` this source can actually answer. */
export interface TitleMeta {
	readonly developer?: string;
	readonly publisher?: string;
	/** Readonly to match the cache schema's decoded shape, which is what round-trips through disk. */
	readonly genres?: ReadonlyArray<string>;
	readonly release_year?: number;
	readonly players?: number;
}

/** One cached metadata verdict, mirroring the art cache's shape (see `art/provider.ts`). */
export interface MetaVerdict {
	meta: TitleMeta | null;
	source: string;
	matcher: number;
}

/**
 * The attribute directories we read, and the key each one actually uses INSIDE the file — they are
 * not always the same word (`maxusers/` holds `users N`), and getting that wrong yields a silently
 * empty index rather than an error.
 */
const ATTRIBUTES = [
	{ dir: "developer", key: "developer" },
	{ dir: "publisher", key: "publisher" },
	{ dir: "genre", key: "genre" },
	{ dir: "releaseyear", key: "releaseyear" },
	{ dir: "maxusers", key: "users" },
] as const;

type AttrDir = (typeof ATTRIBUTES)[number]["dir"];

/**
 * Systems whose thumbnail name and metadata name differ. `libretroSystem` is authored for the
 * thumbnails repo; where the metadata repo spells it differently, map it here rather than putting a
 * second name on every Platform.
 */
const SYSTEM_ALIASES: Record<string, string> = {
	"Sinclair - ZX Spectrum": "Sinclair - ZX Spectrum +3",
	"Microsoft - MSX2": "Microsoft - MSX 2",
};

const BASE =
	"https://raw.githubusercontent.com/libretro/libretro-database/master/metadat";

/** Fetch one attribute file's text, or `null` when the system has no such dat. Injected for tests. */
export type DatFetcher = (
	dir: AttrDir,
	system: string,
) => Promise<string | null>;

/** The URL for one attribute file — exported so the disk cache can key on the same shape. */
export const datUrl = (dir: string, system: string): string =>
	`${BASE}/${dir}/${encodeURIComponent(system)}.dat`;

/**
 * Parse one attribute dat into `No-Intro name → value`.
 *
 * Values are quoted strings for text attributes and BARE NUMBERS for `users`, so both forms are
 * accepted; a parser that only understood quotes would return an empty player count for every title
 * and look exactly like "libretro has no data".
 */
export const parseDat = (text: string, key: string): Map<string, string> => {
	const out = new Map<string, string>();
	const valueRe = new RegExp(`(?:^|\\s)${key}\\s+(?:"([^"]*)"|([^\\s)"]+))`);
	// Blocks are `game ( … )`; splitting on the opener is enough because the only nesting is
	// `rom ( crc … )`, which carries neither a `comment` nor an attribute key.
	for (const block of text.split(/\bgame\s*\(/g).slice(1)) {
		const name = /(?:^|\s)comment\s+"([^"]*)"/.exec(block)?.[1];
		if (!name) continue;
		const m = valueRe.exec(block);
		const value = (m?.[1] ?? m?.[2] ?? "").trim();
		if (value) out.set(name, value);
	}
	return out;
};

/** Split a genre field into the host's `genres` array (`"Action / Adventure"`, `"Role-Playing"`). */
const splitGenres = (value: string): string[] =>
	value
		.split(/[,/]/)
		.map((g) => g.trim())
		.filter(Boolean);

/**
 * A per-system metadata index, built once and reused for every title on that platform.
 *
 * Deliberately per-system rather than per-title: a sync of 3000 SNES ROMs reads five files, not
 * fifteen thousand requests.
 */
export class LibretroMetaSource {
	readonly id = "libretro-db";
	readonly matcherVersion = 1;
	/** system → attribute → (name → value). `null` marks a system with no dats, so we ask once. */
	private readonly indexes = new Map<
		string,
		Map<AttrDir, Map<string, string>> | null
	>();

	constructor(private readonly fetchDat: DatFetcher) {}

	/** Load (once) every attribute index for a system. `null` = this system has no metadata at all. */
	private async indexFor(
		system: string,
	): Promise<Map<AttrDir, Map<string, string>> | null> {
		const cached = this.indexes.get(system);
		if (cached !== undefined) return cached;
		const resolved = SYSTEM_ALIASES[system] ?? system;
		const built = new Map<AttrDir, Map<string, string>>();
		for (const { dir, key } of ATTRIBUTES) {
			const text = await this.fetchDat(dir, resolved);
			if (text === null) continue;
			built.set(dir, parseDat(text, key));
		}
		const result = built.size > 0 ? built : null;
		this.indexes.set(system, result);
		return result;
	}

	/**
	 * Metadata for one title, or `null` when the system or the title is unknown.
	 *
	 * Matching walks the same widening ladder art uses — the exact No-Intro name first, then the
	 * region-tagged display title, then the bare title — because a library's filenames are only ever
	 * approximately No-Intro, and an exact-only match silently yields nothing for most real dumps.
	 */
	async lookup(system: string, parsed: ParsedTitle): Promise<TitleMeta | null> {
		const index = await this.indexFor(system);
		if (!index) return null;
		const names = [
			parsed.noIntroName,
			...(parsed.region ? [`${parsed.displayTitle} (${parsed.region})`] : []),
			parsed.displayTitle,
		]
			.map((n) => n.trim())
			.filter(Boolean);

		const pick = (dir: AttrDir): string | undefined => {
			const table = index.get(dir);
			if (!table) return undefined;
			for (const n of names) {
				const hit = table.get(n);
				if (hit !== undefined) return hit;
			}
			return undefined;
		};

		const meta: {
			-readonly [K in keyof TitleMeta]: TitleMeta[K];
		} = {};
		const developer = pick("developer");
		if (developer) meta.developer = developer;
		const publisher = pick("publisher");
		if (publisher) meta.publisher = publisher;
		const genre = pick("genre");
		if (genre) {
			const genres = splitGenres(genre);
			if (genres.length > 0) meta.genres = genres;
		}
		const year = Number.parseInt(pick("releaseyear") ?? "", 10);
		// Guard the range: a dat carrying a stray `0` or a full date would otherwise publish a
		// nonsense year to every client that renders one.
		if (Number.isFinite(year) && year >= 1970 && year <= 2100) {
			meta.release_year = year;
		}
		// `maxusers` is the DIRECTORY (the index's key); `users` is the field inside the file.
		const players = Number.parseInt(pick("maxusers") ?? "", 10);
		if (Number.isFinite(players) && players > 0 && players <= 255) {
			meta.players = players;
		}
		return Object.keys(meta).length > 0 ? meta : null;
	}
}

/** One title needing metadata — the warm phase's unit of work. */
export interface MetaTarget {
	externalId: string;
	/** The platform's `libretroSystem`, or undefined for a platform with no metadata catalogue. */
	system: string | undefined;
	parsed: ParsedTitle;
}

/**
 * Fill `cache.meta` for every target missing a fresh verdict, mirroring `warmArt` exactly: a
 * definitive answer — including "this title has no metadata" — is cached so we never re-probe, while
 * a transient failure throws and is left uncached so the next sync retries.
 *
 * Returns how many titles were (re)resolved.
 */
export const warmMeta = async (
	source: LibretroMetaSource,
	targets: ReadonlyArray<MetaTarget>,
	cache: { meta: Record<string, MetaVerdict> },
	opts?: { log?: (line: string) => void },
): Promise<number> => {
	const log = opts?.log ?? (() => {});
	let resolved = 0;
	for (const t of targets) {
		const v = cache.meta[t.externalId];
		if (v && v.source === source.id && v.matcher === source.matcherVersion) {
			continue;
		}
		try {
			const meta = t.system ? await source.lookup(t.system, t.parsed) : null;
			cache.meta[t.externalId] = {
				meta,
				source: source.id,
				matcher: source.matcherVersion,
			};
			resolved++;
		} catch (e) {
			log(`meta: ${t.parsed.displayTitle}: ${e}`);
		}
	}
	return resolved;
};
