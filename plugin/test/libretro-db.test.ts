// The libretro-database reader: the dat grammar, the widening name match, and the guards that stop
// a malformed upstream value reaching a client. Samples are verbatim from the real files.
import { describe, expect, test } from "bun:test";
import { parseTitle } from "../src/domain/titles.js";
import {
	type DatFetcher,
	LibretroMetaSource,
	type MetaVerdict,
	parseDat,
	warmMeta,
} from "../src/meta/libretro-db.js";

const DEVELOPER_DAT = `clrmamepro (
	name "Nintendo - Super Nintendo Entertainment System"
	description "Nintendo - Super Nintendo Entertainment System"
)

game (
	comment "Chrono Trigger (USA)"
	developer "Square"
	rom ( crc F2EE11F9 )
)

game (
	comment "Super Metroid (Japan, USA) (En,Ja)"
	developer "Nintendo R&D1"
	rom ( crc D63925A7 )
)
`;

// The trap: `users` is an UNQUOTED number, unlike every text attribute.
const MAXUSERS_DAT = `game (
	comment "Chrono Trigger (USA)"
	users 1
	rom ( crc F2EE11F9 )
)

game (
	comment "Super Metroid (Japan, USA) (En,Ja)"
	users 2
	rom ( crc D63925A7 )
)
`;

const GENRE_DAT = `game (
	comment "Chrono Trigger (USA)"
	genre "Role-Playing, Adventure"
	rom ( crc F2EE11F9 )
)
`;

const YEAR_DAT = `game (
	comment "Chrono Trigger (USA)"
	releaseyear "1995"
	rom ( crc F2EE11F9 )
)
`;

/** A fetcher over a `{ "<dir>/<system>": text }` map; anything absent is a 404 (`null`). */
const fetcherFor = (files: Record<string, string>): DatFetcher => {
	return async (dir, system) => files[`${dir}/${system}`] ?? null;
};

const SNES = "Nintendo - Super Nintendo Entertainment System";
const fullFetcher = fetcherFor({
	[`developer/${SNES}`]: DEVELOPER_DAT,
	[`maxusers/${SNES}`]: MAXUSERS_DAT,
	[`genre/${SNES}`]: GENRE_DAT,
	[`releaseyear/${SNES}`]: YEAR_DAT,
});

describe("parseDat", () => {
	test("keys by `comment` and reads a quoted value", () => {
		const table = parseDat(DEVELOPER_DAT, "developer");
		expect(table.get("Chrono Trigger (USA)")).toBe("Square");
		expect(table.get("Super Metroid (Japan, USA) (En,Ja)")).toBe(
			"Nintendo R&D1",
		);
		// The clrmamepro header is not a game and must not become one.
		expect(table.size).toBe(2);
	});

	test("reads an UNQUOTED numeric value", () => {
		// A parser that only understood quotes would return an empty table here, which looks
		// identical to "libretro has no player counts" — silent and wrong.
		const table = parseDat(MAXUSERS_DAT, "users");
		expect(table.get("Chrono Trigger (USA)")).toBe("1");
		expect(table.get("Super Metroid (Japan, USA) (En,Ja)")).toBe("2");
	});

	test("a block with no comment is skipped, not crashed on", () => {
		expect(
			parseDat('game (\n\tdeveloper "Orphan"\n)\n', "developer").size,
		).toBe(0);
	});
});

describe("LibretroMetaSource.lookup", () => {
	test("resolves every available field for an exact No-Intro name", async () => {
		const src = new LibretroMetaSource(fullFetcher);
		const meta = await src.lookup(SNES, parseTitle("Chrono Trigger (USA)"));
		expect(meta?.developer).toBe("Square");
		expect(meta?.genres).toEqual(["Role-Playing", "Adventure"]);
		expect(meta?.release_year).toBe(1995);
		expect(meta?.players).toBe(1);
		// No publisher dat was provided — the key stays ABSENT rather than becoming a null on the
		// wire, which is the trap this plugin's contract documents at length.
		expect(meta && "publisher" in meta).toBe(false);
	});

	test("falls back through region-tagged and bare titles", async () => {
		const src = new LibretroMetaSource(fullFetcher);
		// The file on disk is `Chrono Trigger (USA) (Rev 1).sfc` — not an exact dat key, which is the
		// normal case for a real library rather than the exception.
		const meta = await src.lookup(
			SNES,
			parseTitle("Chrono Trigger (USA) (Rev 1)"),
		);
		expect(meta?.developer).toBe("Square");
	});

	test("a system with no dats resolves to null, and is asked for only once", async () => {
		let calls = 0;
		const src = new LibretroMetaSource(async () => {
			calls++;
			return null;
		});
		expect(
			await src.lookup("Sony - PlayStation 3", parseTitle("Whatever")),
		).toBe(null);
		const after = calls;
		await src.lookup("Sony - PlayStation 3", parseTitle("Another"));
		// Memoized per system: a 3000-title PS3 library must not re-probe five files per game.
		expect(calls).toBe(after);
	});

	test("nonsense numbers are refused rather than published", async () => {
		const src = new LibretroMetaSource(
			fetcherFor({
				[`releaseyear/${SNES}`]:
					'game (\n\tcomment "X"\n\treleaseyear "0"\n)\n',
				[`maxusers/${SNES}`]: 'game (\n\tcomment "X"\n\tusers 0\n)\n',
			}),
		);
		expect(await src.lookup(SNES, parseTitle("X"))).toBe(null);
	});
});

describe("warmMeta", () => {
	test("caches a definitive verdict once, including 'no metadata'", async () => {
		const src = new LibretroMetaSource(fullFetcher);
		const cache: { meta: Record<string, MetaVerdict> } = { meta: {} };
		const targets = [
			{
				externalId: "snes/ct.sfc",
				system: SNES,
				parsed: parseTitle("Chrono Trigger (USA)"),
			},
			// A folder-shaped platform has no catalogue at all — still a verdict, so it is not retried.
			{
				externalId: "ps3/demons.souls",
				system: undefined,
				parsed: parseTitle("Demon's Souls [BLES00932]"),
			},
		];
		expect(await warmMeta(src, targets, cache)).toBe(2);
		expect(cache.meta["snes/ct.sfc"]?.meta?.developer).toBe("Square");
		expect(cache.meta["ps3/demons.souls"]?.meta).toBe(null);
		// Second pass: everything is fresh, nothing is re-resolved.
		expect(await warmMeta(src, targets, cache)).toBe(0);
	});
});
