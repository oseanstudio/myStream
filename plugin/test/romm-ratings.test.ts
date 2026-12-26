import { describe, expect, test } from "bun:test";
import { ageRatingsOf } from "../src/domain/romm/ratings.js";

describe("RomM's age ratings", () => {
	test("every provider's, each name once, other boards left out", () => {
		expect(
			ageRatingsOf({
				igdb_metadata: {
					age_ratings: [
						{ category: "ESRB", rating: "E10+" },
						{ category: "PEGI", rating: "12" },
						{ category: "CERO", rating: "B" },
					],
				},
				ss_metadata: {
					age_ratings: [
						{ category: "PEGI", rating: "12" },
						{ category: "USK", rating: "6" },
					],
				},
				launchbox_metadata: { esrb: "T - Teen" },
			}),
		).toEqual(["ESRB E10+", "PEGI 12", "USK 6", "ESRB T"]);
	});

	test("a list the user typed stands for the providers'", () => {
		expect(
			ageRatingsOf({
				manual_metadata: { age_ratings: ["PEGI:7", "ESRB:K-A", "nonsense"] },
				igdb_metadata: { age_ratings: [{ category: "PEGI", rating: "18" }] },
			}),
		).toEqual(["PEGI 7", "ESRB E"]);
	});

	test("no data and no rating are told apart", () => {
		expect(ageRatingsOf({ igdb_metadata: null })).toBeUndefined();
		expect(ageRatingsOf({ igdb_metadata: {}, ss_metadata: {} })).toEqual([]);
	});
});
