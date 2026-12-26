// The metadata an entry takes from Playnite's own fields.
import { describe, expect, test } from "bun:test";
import type { ExportedGame } from "@playnite/contract";
import {
	ageRatingsFor,
	metaFor,
	platformFor,
} from "../src/domain/reconcile.js";

const game = (over: Partial<ExportedGame>): ExportedGame => ({
	id: "3f2504e0-4f89-11d3-9a0c-0305e82c3301",
	name: "Hades",
	installed: true,
	hidden: false,
	source: "Steam",
	platforms: [],
	cover: null,
	background: null,
	icon: null,
	installDir: null,
	exe: null,
	processName: null,
	developers: [],
	publishers: [],
	genres: [],
	ageRatings: [],
	categories: [],
	features: [],
	tags: [],
	releaseYear: null,
	description: null,
	...over,
});

describe("the platform", () => {
	test("Playnite's PC variants read as PC; an emulated system keeps its name", () => {
		expect(platformFor(["PC (Windows)"])).toBe("PC");
		expect(platformFor(["Nintendo Switch", "PC (Windows)"])).toBe(
			"Nintendo Switch",
		);
		expect(platformFor([])).toBeUndefined();
	});
});

describe("metadata", () => {
	test("forwards developers, publishers, year, genres and description", () => {
		expect(
			metaFor(
				game({
					platforms: ["PC (Windows)"],
					developers: ["Supergiant Games"],
					publishers: ["Supergiant Games"],
					genres: ["Action", "Roguelike"],
					ageRatings: ["PEGI 12"],
					releaseYear: 2020,
					description: " Defy the god of the dead. ",
				}),
			),
		).toEqual({
			platform: "PC",
			developer: "Supergiant Games",
			publisher: "Supergiant Games",
			release_year: 2020,
			genres: ["Action", "Roguelike"],
			description: "Defy the god of the dead.",
			age_ratings: ["PEGI 12"],
		} as ReturnType<typeof metaFor>);
	});

	test("age ratings by the host's names, other boards left out", () => {
		expect(
			ageRatingsFor(["PEGI 18", "ESRB E10", "usk 6", "CERO B", "Kids", ""]),
		).toEqual(["PEGI 18", "ESRB E10+", "USK 6"]);
	});

	test("an older exporter's game carries none", () => {
		expect(metaFor(game({}))).toEqual({});
	});
});
