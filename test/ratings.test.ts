// Each store's words for a rating, as the host names it. The values are from real answers.
import { Database } from "bun:sqlite";
import { describe, expect, test } from "bun:test";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { recordedRatings, storeRows } from "../src/plugin.js";
import {
	amazonRatings,
	epicRatings,
	gogRatings,
	ratingName,
} from "../src/ratings.js";

describe("age ratings", () => {
	test("Epic's", () => {
		expect(
			epicRatings({
				ageGatings: {
					ACB: { ageControl: 15, gameRating: "Mature" },
					ESRB: { ageControl: 13, gameRating: "Teen" },
					PEGI: { ageControl: 12, gameRating: "PARENTAL GUIDANCE RECOMMENDED" },
					USK: { ageControl: 12, gameRating: "USK ab 12" },
				},
			}),
		).toEqual(["ESRB T", "USK 12"]);
		expect(epicRatings({ ageGatings: {} })).toEqual([]);
		expect(epicRatings(undefined)).toEqual([]);
	});

	test("Amazon's", () => {
		const game = (details: object) => ({
			product: { productDetail: { details } },
		});
		expect(
			amazonRatings(
				game({
					esrbRating: "everyone_10_plus",
					pegiRating: "ages_7_and_over",
					uskRating: "SIX",
				}),
			),
		).toEqual(["ESRB E10+", "PEGI 7", "USK 6"]);
		expect(
			amazonRatings(
				game({ esrbRating: "rating_pending", pegiRating: 12, uskRating: null }),
			),
		).toEqual(["PEGI 12"]);
	});

	test("GOG's", () => {
		expect(
			gogRatings({
				_embedded: {
					esrbRating: { category: { name: "Mature 17+" }, ageRating: 17 },
					pegiRating: { ageRating: 18 },
					uskRating: { ageRating: 0 },
				},
			}),
		).toEqual(["ESRB M", "PEGI 18", "USK 0"]);
	});

	test("every ESRB word", () => {
		expect(
			["Everyone", "Everyone 10+", "Teen", "Mature 17+", "Adults Only 18+"].map(
				(word) => ratingName("ESRB", word),
			),
		).toEqual(["ESRB E", "ESRB E10+", "ESRB T", "ESRB M", "ESRB AO"]);
		expect(ratingName("ESRB", "Early Childhood")).toBeUndefined();
	});
});

test("a game's own store record is the one read", () => {
	const file = path.join(
		fs.mkdtempSync(path.join(os.tmpdir(), "pf-lutris-ages-")),
		"pga.db",
	);
	const db = new Database(file, { create: true });
	db.run(
		"CREATE TABLE games (id INTEGER PRIMARY KEY, name TEXT, installed INTEGER, service TEXT, service_id TEXT)",
	);
	db.run("CREATE TABLE service_games (service TEXT, appid TEXT, details TEXT)");
	const game = db.prepare(
		"INSERT INTO games (name, installed, service, service_id) VALUES (?, ?, ?, ?)",
	);
	game.run("Epic one", 1, "egs", "Quail");
	game.run("Amazon one", 1, "amazon", "e1");
	game.run("GOG one", 1, "gog", "1207664663");
	game.run("Not installed", 0, "egs", "Quail");
	game.run("Added by hand", 1, null, null);
	const store = db.prepare("INSERT INTO service_games VALUES (?, ?, ?)");
	store.run(
		"egs",
		"Quail",
		JSON.stringify({ ageGatings: { USK: { gameRating: "USK ab 6" } } }),
	);
	store.run(
		"amazon",
		"e1",
		JSON.stringify({
			product: { productDetail: { details: { esrbRating: "teen" } } },
		}),
	);
	db.close();
	expect(
		storeRows(file).map((r) => [r.service, r.service_id, recordedRatings(r)]),
	).toEqual([
		["egs", "Quail", ["USK 6"]],
		["amazon", "e1", ["ESRB T"]],
		["gog", "1207664663", []],
	]);
});
