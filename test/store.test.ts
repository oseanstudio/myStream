// The store lookup: one `IStoreBrowseService/GetItems` item → hashed art and metadata, and how it
// is laid over an entry whose local art must still win.
import { describe, expect, test } from "bun:test";
import { storeItemOf, withStoreItem } from "../src/plugin.js";

const ASSETS = "https://shared.fastly.steamstatic.com/store_item_assets/";

const item = {
	appid: 2344520,
	assets: {
		// biome-ignore lint/suspicious/noTemplateCurlyInString: Steam's own placeholder, verbatim.
		asset_url_format: "steam/apps/2344520/${FILENAME}?t=1",
		library_capsule: "aa/library_capsule.jpg",
		library_capsule_2x: "aa/library_capsule_2x.jpg",
		library_hero: "bb/library_hero.jpg",
		header: "cc/header.jpg",
	},
	basic_info: {
		short_description: " Join the fight. ",
		developers: [{ name: "Blizzard Entertainment, Inc." }],
		publishers: [{ name: "Blizzard Entertainment, Inc." }],
	},
	release: { steam_release_date: 1697568600, original_release_date: 0 },
};

describe("a store item", () => {
	test("maps hashed asset paths and metadata", () => {
		expect(storeItemOf(item)).toEqual([
			2344520,
			{
				portrait: `${ASSETS}steam/apps/2344520/aa/library_capsule_2x.jpg?t=1`,
				hero: `${ASSETS}steam/apps/2344520/bb/library_hero.jpg?t=1`,
				header: `${ASSETS}steam/apps/2344520/cc/header.jpg?t=1`,
				description: "Join the fight.",
				developer: "Blizzard Entertainment, Inc.",
				publisher: "Blizzard Entertainment, Inc.",
				release_year: 2023,
			},
		]);
	});

	test("an item without an appid is skipped, and a bare one is empty", () => {
		expect(storeItemOf({})).toBeUndefined();
		expect(storeItemOf({ appid: 1 })).toEqual([1, {}]);
	});

	test("category 54 marks VR Only; 53 (VR Supported) does not", () => {
		const vr = (ids: number[]) =>
			storeItemOf({ appid: 1, categories: { feature_categoryids: ids } });
		expect(vr([22, 52, 54])).toEqual([1, { vr_only: true }]);
		expect(vr([22, 52, 53])).toEqual([1, {}]);
	});
});

describe("laying a store item over an entry", () => {
	const entry = {
		external_id: "2344520",
		title: "Diablo IV",
		art: {
			portrait: "file:///steam/librarycache/2344520/library_600x900.jpg",
			hero: "https://cdn.cloudflare.steamstatic.com/steam/apps/2344520/library_hero.jpg",
		},
		platform: "PC",
	};

	test("a local file wins; the store replaces the CDN guess and adds metadata", () => {
		const [, it] = storeItemOf(item) ?? [];
		const e = withStoreItem(entry, it);
		expect(e.art?.portrait).toBe(entry.art.portrait);
		expect(e.art?.hero).toBe(
			`${ASSETS}steam/apps/2344520/bb/library_hero.jpg?t=1`,
		);
		expect(e.art?.header).toBe(`${ASSETS}steam/apps/2344520/cc/header.jpg?t=1`);
		expect(e.publisher).toBe("Blizzard Entertainment, Inc.");
	});

	test("vr_only stays off the entry", () => {
		expect(withStoreItem(entry, { vr_only: true })).toEqual(entry);
	});

	test("no item changes nothing", () => {
		expect(withStoreItem(entry, undefined)).toEqual(entry);
	});
});
