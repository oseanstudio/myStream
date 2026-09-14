// The metadata Heroic's library cache carries beside each title.
import { describe, expect, test } from "bun:test";
import { metaOf } from "../src/plugin.js";

describe("library cache metadata", () => {
	test("sends the short blurb, developer, year and genres", () => {
		expect(
			metaOf({
				app_name: "Sugar",
				developer: " Studio ",
				description: "A long description.",
				extra: {
					about: { shortDescription: "Short.", description: "Long." },
					releaseDate: "2020-05-14T00:00:00.000Z",
					genres: ["Action", " ", "Indie"],
				},
			}),
		).toEqual({
			description: "Short.",
			developer: "Studio",
			release_year: 2020,
			genres: ["Action", "Indie"],
		});
	});

	test("falls back to the top-level description and drops a junk date", () => {
		expect(
			metaOf({ description: "Only this.", extra: { releaseDate: "TBA" } }),
		).toEqual({ description: "Only this." });
		expect(metaOf({})).toEqual({});
	});
});
