// Each store's words for a rating, as the host names it. The values are from real answers.
import { describe, expect, test } from "bun:test";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { runnerGames } from "../src/plugin.js";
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

test("a runner's own records reach its installed games", () => {
	const root = fs.mkdtempSync(path.join(os.tmpdir(), "pf-heroic-ages-"));
	const write = (rel: string, doc: unknown) => {
		const file = path.join(root, rel);
		fs.mkdirSync(path.dirname(file), { recursive: true });
		fs.writeFileSync(file, JSON.stringify(doc));
	};
	const dir = path.join(root, "game");
	fs.mkdirSync(dir);
	write("store_cache/legendary_library.json", {
		library: [{ app_name: "Quail", title: "Quail" }],
	});
	write("legendaryConfig/legendary/installed.json", {
		Quail: { app_name: "Quail", install_path: dir },
	});
	write("legendaryConfig/legendary/metadata/Quail.json", {
		app_name: "Quail",
		metadata: { ageGatings: { PEGI: { gameRating: "PEGI 12" } } },
	});
	write("store_cache/nile_library.json", {
		library: [{ app_name: "amzn1.x", title: "Xeno" }],
	});
	write("nile_config/nile/installed.json", [{ id: "amzn1.x", path: dir }]);
	write("nile_config/nile/library.json", [
		{
			id: "e1",
			product: {
				id: "amzn1.x",
				productDetail: { details: { esrbRating: "teen" } },
			},
		},
	]);
	expect(
		runnerGames(root, {
			runner: "legendary",
			file: "legendary_library.json",
			key: "library",
			installed: "legendaryConfig/legendary/installed.json",
		}),
	).toMatchObject([{ title: "Quail", age_ratings: ["PEGI 12"] }]);
	expect(
		runnerGames(root, {
			runner: "nile",
			file: "nile_library.json",
			key: "library",
			installed: "nile_config/nile/installed.json",
		}),
	).toMatchObject([{ title: "Xeno", age_ratings: ["ESRB T"] }]);
});
