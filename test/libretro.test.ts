// The name ladder, the dat grammar, and the guards that keep an unknown answer from being cached as
// "nothing there". Dat samples are verbatim from libretro-database.
import { describe, expect, test } from "bun:test";
import { type DatFetcher, LibretroDb, parseDat } from "../src/db.js";
import {
	boxartUrl,
	candidateNames,
	findBoxart,
	sanitizeName,
} from "../src/thumbs.js";
import { parseNoIntro, splitLibretroId } from "../src/titles.js";

const SNES = "Nintendo - Super Nintendo Entertainment System";

describe("names", () => {
	test("a libretro id splits at the first slash", () => {
		const s = splitLibretroId(`${SNES}/Chrono Trigger (USA) (Rev 1)`);
		expect(s?.system).toBe(SNES);
		expect(s?.name).toEqual({
			full: "Chrono Trigger (USA) (Rev 1)",
			base: "Chrono Trigger",
			region: "USA",
		});
		expect(splitLibretroId("no-slash")).toBeUndefined();
		expect(splitLibretroId(`${SNES}/`)).toBeUndefined();
	});

	test("the article moves to the front of the base title", () => {
		expect(parseNoIntro("Legend of Zelda, The (Europe)").base).toBe(
			"The Legend of Zelda",
		);
		expect(parseNoIntro("Super Metroid (Japan, USA) (En,Ja)").region).toBe(
			"Japan",
		);
	});

	test("the ladder walks exact → own region → common regions → bare", () => {
		const names = candidateNames(parseNoIntro("Chrono Trigger (USA) (Rev 1)"));
		expect(names[0]).toBe("Chrono Trigger (USA) (Rev 1)");
		expect(names).toContain("Chrono Trigger (USA)");
		expect(names).toContain("Chrono Trigger (Europe)");
		expect(names.at(-1)).toBe("Chrono Trigger");
	});

	test("forbidden characters become underscores", () => {
		expect(sanitizeName("Ratchet & Clank")).toBe("Ratchet _ Clank");
		expect(sanitizeName("Where in the World?")).toBe("Where in the World_");
	});
});

describe("box art", () => {
	const name = parseNoIntro("Chrono Trigger (USA) (Rev 1)");
	test("the first hit on the ladder wins", async () => {
		const hit = boxartUrl(SNES, "Chrono Trigger (USA)");
		expect(
			await findBoxart(SNES, name, async (u) => (u === hit ? "hit" : "miss")),
		).toBe(hit);
	});

	test("definite misses everywhere is no art", async () => {
		expect(await findBoxart(SNES, name, async () => "miss")).toBeUndefined();
	});

	test("an unknown answer throws, so the lookup is retried", async () => {
		await expect(findBoxart(SNES, name, async () => "error")).rejects.toThrow();
	});
});

const DEVELOPER_DAT = `clrmamepro (
	name "${SNES}"
)

game (
	comment "Chrono Trigger (USA)"
	developer "Square"
	rom ( crc F2EE11F9 )
)
`;
const MAXUSERS_DAT = `game (
	comment "Chrono Trigger (USA)"
	users 1
)
`;
const GENRE_DAT = `game (
	comment "Chrono Trigger (USA)"
	genre "Role-Playing, Adventure"
)
`;
const YEAR_DAT = `game (
	comment "Chrono Trigger (USA)"
	releaseyear "1995"
)
game (
	comment "Broken (USA)"
	releaseyear "0"
)
`;

const fetcherFor =
	(files: Record<string, string>): DatFetcher =>
	async (dir, system) =>
		files[`${dir}/${system}`] ?? null;

describe("libretro-database", () => {
	test("keys by comment; quoted and bare values both read", () => {
		expect(
			parseDat(DEVELOPER_DAT, "developer").get("Chrono Trigger (USA)"),
		).toBe("Square");
		expect(parseDat(MAXUSERS_DAT, "users").get("Chrono Trigger (USA)")).toBe(
			"1",
		);
		expect(parseDat(DEVELOPER_DAT, "developer").size).toBe(1);
	});

	test("a lookup widens from the exact name to the region-tagged base", async () => {
		const db = new LibretroDb(
			fetcherFor({
				[`developer/${SNES}`]: DEVELOPER_DAT,
				[`maxusers/${SNES}`]: MAXUSERS_DAT,
				[`genre/${SNES}`]: GENRE_DAT,
				[`releaseyear/${SNES}`]: YEAR_DAT,
			}),
		);
		expect(
			await db.lookup(SNES, parseNoIntro("Chrono Trigger (USA) (Rev 1)")),
		).toEqual({
			developer: "Square",
			genres: ["Role-Playing", "Adventure"],
			release_year: 1995,
			players: 1,
		});
		expect(await db.lookup(SNES, parseNoIntro("Broken (USA)"))).toBeNull();
		expect(
			await db.lookup("Sony - PlayStation 3", parseNoIntro("X")),
		).toBeNull();
	});

	test("a system that failed to load is asked again", async () => {
		let calls = 0;
		const db = new LibretroDb(async () => {
			calls += 1;
			if (calls === 1) throw new Error("offline");
			return DEVELOPER_DAT;
		});
		await expect(
			db.lookup(SNES, parseNoIntro("Chrono Trigger (USA)")),
		).rejects.toThrow();
		await Promise.resolve();
		expect(
			(await db.lookup(SNES, parseNoIntro("Chrono Trigger (USA)")))?.developer,
		).toBe("Square");
	});
});
