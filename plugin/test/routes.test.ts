// The console's tab links to the route the page reads back: the two must agree on every id.
import { describe, expect, test } from "bun:test";
import { gameOfRoute, gameRoute } from "@rom-manager/contract";

describe("a game's route", () => {
	test("is one segment that reads back as the same id", () => {
		for (const id of [
			"romm/romm.lan/5",
			"snes/Chrono Trigger (USA).sfc",
			"switch/ゼルダの伝説.nsp",
		]) {
			const route = gameRoute(id);
			expect(route).toMatch(/^game\.[A-Za-z0-9_-]+$/);
			expect(gameOfRoute(route)).toBe(id);
		}
		expect(gameOfRoute("games")).toBeUndefined();
		expect(gameOfRoute("game.%%%")).toBeUndefined();
	});
});
