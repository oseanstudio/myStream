import { describe, expect, test } from "bun:test";
import type { LibraryEntry } from "@punktfunk/plugin-kit/metadata";
import { Effect, Exit } from "effect";
import { type Fetch, makeClient, searchTerm, validUid } from "../src/igdb.js";
import {
	ageRatings,
	bestHit,
	localPlayers,
	storeIds,
	toFound,
} from "../src/plugin.js";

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
	test("store ids: Steam first, a shortcut's 64-bit id is none", () => {
		expect(storeIds(entry("steam:1145360"))).toEqual([[1, "1145360"]]);
		expect(storeIds(entry("steam:13234567890123456789"))).toEqual([]);
		expect(
			storeIds(entry("heroic:x", { ids: { epic: "abc", gog: "1207658924" } })),
		).toEqual([
			[5, "1207658924"],
			[26, "abc"],
		]);
	});

	test("the same name wins, then the entry's year, then the first hit", () => {
		const y = (year: number) => Date.UTC(year, 5, 1) / 1000;
		const hits = [
			{ id: 1, name: "Hades II", first_release_date: y(2024) },
			{ id: 2, name: "Hades", first_release_date: y(2018) },
			{ id: 3, name: "HADES!", first_release_date: y(2020) },
		];
		expect(bestHit(hits, "Hades", undefined)?.id).toBe(2);
		expect(bestHit(hits, "Hades", 2020)?.id).toBe(3);
		expect(bestHit(hits, "Something else", 2024)?.id).toBe(1);
		expect(bestHit([], "Hades", 2018)).toBeUndefined();
	});

	test("search text can't end the query string; odd store ids are refused", () => {
		expect(searchTerm('Say "Hi"; fields *')).toBe("Say Hi fields *");
		expect(validUid("1145360")).toBe(true);
		expect(validUid('1" | id = 1')).toBe(false);
	});
});

describe("details", () => {
	const game = {
		id: 1,
		name: "Hades",
		first_release_date: Date.UTC(2020, 8, 17) / 1000,
		summary: " A rogue-like dungeon crawler. ",
		genres: [{ name: "Role-playing (RPG)" }, { name: "Indie" }],
		involved_companies: [
			{ developer: true, publisher: true, company: { name: "Supergiant" } },
			{ publisher: true, company: { name: "Private Division" } },
		],
		cover: { image_id: "co1" },
		artworks: [{ image_id: "ar1", width: 1920, height: 1080 }],
		multiplayer_modes: [{ offlinemax: 2, offlinecoopmax: 4 }],
	};

	test("ratings by a board the host knows, under its names", () => {
		const by = (name: string, rating: string) => ({
			organization: { name },
			rating_category: { rating },
		});
		const age_ratings = [
			by("PEGI", "12"),
			by("CERO", "B"),
			by("ESRB", "E10"),
			by("ESRB", "RP"),
			{ organization: { name: "USK" } },
		];
		expect(ageRatings({ ...game, age_ratings })).toEqual([
			"PEGI 12",
			"ESRB E10+",
		]);
		expect(ageRatings(game)).toEqual([]);
	});

	test("maps IGDB's game onto the library's fields", () => {
		const found = toFound(game);
		expect(found.meta).toEqual({
			description: "A rogue-like dungeon crawler.",
			developer: "Supergiant",
			publisher: "Supergiant, Private Division",
			release_year: 2020,
			genres: ["Role-playing (RPG)", "Indie"],
			players: 4,
		});
		expect(found.art?.portrait).toBe(
			"https://images.igdb.com/igdb/image/upload/t_cover_big_2x/co1.jpg",
		);
		expect(found.art?.hero).toBe(
			"https://images.igdb.com/igdb/image/upload/t_1080p/ar1.jpg",
		);
	});

	test("no multiplayer mode claims no player count", () => {
		expect(localPlayers({ id: 1, name: "x" })).toBeUndefined();
		expect(
			localPlayers({
				id: 1,
				name: "x",
				multiplayer_modes: [{ offlinemax: 0 }],
			}),
		).toBeUndefined();
	});
});

interface Call {
	readonly url: string;
	readonly auth?: string;
	readonly body?: string;
}

/** Answers the token URL with a fresh token each time, the API with `api` in order. */
const fakeTwitch = (
	api: Array<[number, unknown, Record<string, string>?]>,
	calls: Call[],
	tokenStatus = 200,
): Fetch => {
	let minted = 0;
	return async (url, init) => {
		const headers = (init.headers ?? {}) as Record<string, string>;
		calls.push({
			url,
			auth: headers.authorization,
			body: init.body as string | undefined,
		});
		if (url.startsWith("https://id.twitch.tv/")) {
			minted += 1;
			return new Response(
				JSON.stringify({ access_token: `t${minted}`, expires_in: 3600 }),
				{ status: tokenStatus },
			);
		}
		const [status, body, h] = api.shift() ?? [500, {}];
		return new Response(JSON.stringify(body), { status, headers: h });
	};
};

let n = 0;
/** A distinct client ID per test, so the token cache never leaks between them. */
const fresh = () => `id${++n}`;

describe("client", () => {
	test("mints a token once, sends it and the client ID, reads rows", async () => {
		const calls: Call[] = [];
		const igdb = makeClient(fresh(), "s", {
			gapMs: 0,
			fetch: fakeTwitch(
				[
					[200, [{ game: { id: 7, name: "Hades" } }]],
					[200, [{ id: 7, name: "Hades" }]],
				],
				calls,
			),
		});
		expect(await Effect.runPromise(igdb.byStore(1, "1145360"))).toEqual({
			id: 7,
			name: "Hades",
		});
		expect(await Effect.runPromise(igdb.game("7"))).toEqual({
			id: 7,
			name: "Hades",
		});
		expect(calls.map((c) => c.url.split("?")[0])).toEqual([
			"https://id.twitch.tv/oauth2/token",
			"https://api.igdb.com/v4/external_games",
			"https://api.igdb.com/v4/games",
		]);
		expect(calls[1]?.auth).toBe("Bearer t1");
		expect(calls[1]?.body).toContain(
			'where external_game_source = 1 & uid = "1145360"',
		);
	});

	test("a 401 gets one new token and retries", async () => {
		const calls: Call[] = [];
		const igdb = makeClient(fresh(), "s", {
			gapMs: 0,
			fetch: fakeTwitch(
				[
					[401, {}],
					[200, [{ id: 7, name: "Hades" }]],
				],
				calls,
			),
		});
		expect((await Effect.runPromise(igdb.game("7")))?.id).toBe(7);
		expect(calls.map((c) => c.auth ?? "token")).toEqual([
			"token",
			"Bearer t1",
			"token",
			"Bearer t2",
		]);
	});

	test("a refused secret stops the round, a 429 slows down", async () => {
		const refused = await Effect.runPromiseExit(
			makeClient(fresh(), "bad", {
				gapMs: 0,
				fetch: fakeTwitch([], [], 403),
			}).game("7"),
		);
		expect(Exit.isFailure(refused) && JSON.stringify(refused.cause)).toContain(
			"SourceUnauthorized",
		);
		const limited = await Effect.runPromiseExit(
			makeClient(fresh(), "s", {
				gapMs: 0,
				fetch: fakeTwitch([[429, {}, { "retry-after": "2" }]], []),
			}).game("7"),
		);
		expect(Exit.isFailure(limited) && JSON.stringify(limited.cause)).toContain(
			"2000",
		);
	});

	test("an id that isn't one is no game, without a request", async () => {
		const calls: Call[] = [];
		const igdb = makeClient(fresh(), "s", {
			gapMs: 0,
			fetch: fakeTwitch([], calls),
		});
		expect(await Effect.runPromise(igdb.game("7; fields *"))).toBeNull();
		expect(await Effect.runPromise(igdb.byStore(1, 'x"'))).toBeNull();
		expect(calls).toEqual([]);
	});
});
