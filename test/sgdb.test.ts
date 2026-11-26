import { describe, expect, test } from "bun:test";
import type { LibraryEntry } from "@punktfunk/plugin-kit/metadata";
import { Effect, Exit } from "effect";
import { bestHit, consoleYears, pickGrid, steamAppid } from "../src/plugin.js";
import { type Fetch, makeClient } from "../src/sgdb.js";

const entry = (
	id: string,
	extra: Partial<LibraryEntry> = {},
): LibraryEntry => ({
	id,
	store: id.split(":")[0] ?? "custom",
	title: "Hades",
	...extra,
});

describe("matching", () => {
	test("a Steam game's appid; a shortcut's 64-bit id is none", () => {
		expect(steamAppid(entry("steam:1145360"))).toBe("1145360");
		expect(steamAppid(entry("steam:13234567890123456789"))).toBeUndefined();
		expect(steamAppid(entry("gog:1", { ids: { steam: "70" } }))).toBe("70");
		expect(steamAppid(entry("custom:abc"))).toBeUndefined();
	});

	test("the same name wins, then the entry's year, then the first related hit", () => {
		const y = (year: number) => Date.UTC(year, 5, 1) / 1000;
		const hits = [
			{ id: 1, name: "Hades II", release_date: y(2024) },
			{ id: 2, name: "Hades", release_date: y(2018) },
			{ id: 3, name: "HADES!", release_date: y(2020) },
		];
		expect(bestHit(hits, "Hades", undefined)?.id).toBe(2);
		expect(bestHit(hits, "Hades", 2020)?.id).toBe(3);
		expect(bestHit(hits, "Something else", 2024)).toBeUndefined();
		expect(bestHit([], "Hades", 2018)).toBeUndefined();
	});

	test("a hit that only shares a word is another game", () => {
		const named = (...names: string[]) =>
			names.map((name, i) => ({ id: i + 1, name }));
		const pick = (title: string, ...names: string[]) =>
			bestHit(named(...names), title, undefined)?.name;
		expect(
			pick("Start the Party!", "Let's Start Managing the Department!"),
		).toBeUndefined();
		expect(
			pick("Disney-Pixar Cars", "Disney•Pixar Brave: The Video Game"),
		).toBeUndefined();
		expect(
			pick("Toy Story 3", "Toy Story 3: The Video Game", "Toy Story"),
		).toBe("Toy Story 3: The Video Game");
		expect(pick("Spikeout: Final Edition", "SpikeOut")).toBe("SpikeOut");
		expect(pick("Loco Roco", "LocoRoco 2", "LocoRoco", "LOCO")).toBe(
			"LocoRoco",
		);
		expect(pick("Pokemon Sword", "Pokémon Shield", "Pokémon Sword")).toBe(
			"Pokémon Sword",
		);
		expect(pick("Luigis Mansion 2 HD", "Luigi's Mansion 2 HD")).toBe(
			"Luigi's Mansion 2 HD",
		);
	});

	test("a sequel number has to match", () => {
		const hits = [
			{ id: 1, name: "Ratchet & Clank" },
			{ id: 2, name: "Virtua Striker 2" },
		];
		expect(bestHit(hits, "Ratchet & Clank 2", undefined)).toBeUndefined();
		expect(bestHit(hits, "Virtua Striker 2 '98", undefined)?.id).toBe(2);
		expect(bestHit(hits, "Ratchet & Clank: Size Matters", undefined)?.id).toBe(
			1,
		);
	});

	test("a console prefers games from its own years, the earlier of one name", () => {
		const y = (year: number) => Date.UTC(year, 5, 1) / 1000;
		const mw = [
			{ id: 2012, name: "Need for Speed: Most Wanted", release_date: y(2012) },
			{ id: 2005, name: "Need for Speed: Most Wanted", release_date: y(2005) },
		];
		const ps2 = consoleYears(entry("custom:a", { platform: "PS2" }));
		const ps3 = consoleYears(entry("custom:b", { platform: "PlayStation 3" }));
		expect(bestHit(mw, "Need for Speed: Most Wanted", undefined, ps2)?.id).toBe(
			2005,
		);
		expect(
			bestHit(
				mw,
				"Need for Speed: Most Wanted - A Criterion Game",
				undefined,
				ps3,
			)?.id,
		).toBe(2012);
		// No console, no reordering: a PC entry keeps the search's order.
		expect(bestHit(mw, "Need for Speed: Most Wanted", undefined)?.id).toBe(
			2012,
		);
		// A port keeps its original's older date and still gets its cover.
		const switchYears = consoleYears(entry("custom:c", { platform: "Switch" }));
		const go = [{ id: 7, name: "Go Vacation", release_date: y(2011) }];
		expect(bestHit(go, "GO Vacation", undefined, switchYears)?.id).toBe(7);
		expect(
			consoleYears(entry("custom:d", { platform: "Model 3" })),
		).toBeUndefined();
	});

	test("grids split into a preferred portrait and header", () => {
		const grids = [
			{ url: "https://x/p1.png", width: 1024, height: 1536 },
			{ url: "https://x/p600.png", width: 600, height: 900 },
			{ url: "https://x/h460.png", width: 460, height: 215 },
			{ url: "https://x/h920.png", width: 920, height: 430 },
		];
		const portrait = (i: { width: number; height: number }) =>
			i.height > i.width;
		const landscape = (i: { width: number; height: number }) =>
			i.width > i.height;
		expect(pickGrid(grids, portrait, [[600, 900]])).toBe("https://x/p600.png");
		expect(pickGrid(grids, landscape, [[920, 430]])).toBe("https://x/h920.png");
		expect(pickGrid(grids, portrait, [[1, 1]])).toBe("https://x/p1.png");
	});
});

const fake =
	(status: number, body: unknown = { success: true, data: [] }, headers = {}) =>
	(calls: string[]): Fetch =>
	async (url, init) => {
		calls.push(
			`${url} ${(init.headers as Record<string, string>).authorization}`,
		);
		return new Response(JSON.stringify(body), { status, headers });
	};

describe("client", () => {
	test("sends the key and reads data", async () => {
		const calls: string[] = [];
		const sgdb = makeClient(
			"k3y",
			fake(200, { success: true, data: [{ id: 7, name: "Hades" }] })(calls),
		);
		const hits = await Effect.runPromise(sgdb.search("Hades & Co"));
		expect(hits).toEqual([{ id: 7, name: "Hades" }]);
		expect(calls[0]).toBe(
			"https://www.steamgriddb.com/api/v2/search/autocomplete/Hades%20%26%20Co Bearer k3y",
		);
	});

	test("a 404 is no game, a 401 stops the round, a 429 slows down", async () => {
		const calls: string[] = [];
		expect(
			await Effect.runPromise(makeClient("k", fake(404)(calls)).game("1")),
		).toBeNull();
		const refused = await Effect.runPromiseExit(
			makeClient("k", fake(401)(calls)).game("1"),
		);
		expect(Exit.isFailure(refused) && JSON.stringify(refused.cause)).toContain(
			"SourceUnauthorized",
		);
		const limited = await Effect.runPromiseExit(
			makeClient("k", fake(429, {}, { "retry-after": "30" })(calls)).game("1"),
		);
		expect(Exit.isFailure(limited) && JSON.stringify(limited.cause)).toContain(
			"30000",
		);
	});
});
