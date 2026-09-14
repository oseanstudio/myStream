// The auto provider's fallback: a SteamGridDB miss becomes a libretro cover.
import { describe, expect, test } from "bun:test";
import type { Artwork } from "@punktfunk/plugin-kit/wire";
import { type ArtProvider, FallbackProvider } from "../src/art/provider.js";

const fake = (id: string, art: Artwork | null): ArtProvider => ({
	id,
	matcherVersion: 1,
	resolve: async () => art,
});

describe("the fallback provider", () => {
	const platform = {} as never;
	const parsed = {} as never;

	test("keeps the first provider's art when it has some", async () => {
		const p = new FallbackProvider(
			fake("sgdb", { portrait: "https://a/p.png" }),
			fake("libretro", { portrait: "https://b/p.png" }),
		);
		expect(await p.resolve(platform, parsed)).toEqual({
			portrait: "https://a/p.png",
		});
	});

	test("falls back on a miss, and says so in its id", async () => {
		const p = new FallbackProvider(
			fake("sgdb", null),
			fake("libretro", { portrait: "https://b/p.png" }),
		);
		expect(await p.resolve(platform, parsed)).toEqual({
			portrait: "https://b/p.png",
		});
		expect(p.id).toBe("sgdb+libretro");
		expect(p.search).toBeUndefined();
	});
});
