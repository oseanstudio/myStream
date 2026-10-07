// The Epic-specific half. Everything else this plugin does (claiming the store, reconciling,
// serving __config, the CLI verbs) is the kit's and is tested there; the real end-to-end proof is
// `punktfunk-plugin-epic parity --compare`, run on a Windows box with Epic actually installed.
import { describe, expect, test } from "bun:test";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import {
	type CatalogItem,
	catalogIndex,
	entryFromManifest,
	launcherEntries,
} from "../src/plugin.js";

/** A real directory, because the manifest filter drops entries whose install dir is gone. */
const installDir = (): string =>
	fs.mkdtempSync(path.join(os.tmpdir(), "pf-epic-"));

const noArt = new Map<string, CatalogItem>();

describe("the manifest filter", () => {
	test("keeps a game and builds the namespace:catalog:appName launch triple", () => {
		const install = installDir();
		const e = entryFromManifest(
			{
				AppName: "Fortnite",
				DisplayName: "Fortnite",
				CatalogNamespace: "fn",
				CatalogItemId: "abc123",
				InstallLocation: install,
				AppCategories: ["games"],
			},
			noArt,
		);
		expect(e?.external_id).toBe("Fortnite");
		expect(e?.title).toBe("Fortnite");
		// The host owns turning this into a com.epicgames.launcher:// URI — the plugin never
		// constructs a command line (D1).
		expect(e?.launch).toEqual({ kind: "epic", value: "fn:abc123:Fortnite" });
		expect(e?.platform).toBe("PC");
	});

	test("falls back to the bare appName when the catalog ids are missing", () => {
		// Some manifests lack them; dropping the launch entirely would be worse than a less
		// robust value.
		const e = entryFromManifest(
			{ AppName: "Solo", InstallLocation: installDir() },
			noArt,
		);
		expect(e?.launch).toEqual({ kind: "epic", value: "Solo" });
		// No DisplayName → the app name is the title, never an empty string.
		expect(e?.title).toBe("Solo");
	});

	test("drops engine components, non-launchable addons, and stale installs", () => {
		const install = installDir();
		// The filter is Playnite's EXCLUSION list rather than a positive `games` match, which
		// drops legitimate titles — the parity gate compares exactly this set.
		expect(
			entryFromManifest(
				{
					AppName: "UE_5.3",
					InstallLocation: install,
					AppCategories: ["engines"],
				},
				noArt,
			),
		).toBeUndefined();
		expect(
			entryFromManifest(
				{ AppName: "DLC", InstallLocation: install, AppCategories: ["addons"] },
				noArt,
			),
		).toBeUndefined();
		// …but a LAUNCHABLE addon is a real, playable thing and stays.
		expect(
			entryFromManifest(
				{
					AppName: "StandaloneExpansion",
					InstallLocation: install,
					AppCategories: ["addons", "addons/launchable"],
				},
				noArt,
			),
		).toBeDefined();
		// An install dir that no longer exists is a stale record.
		expect(
			entryFromManifest(
				{ AppName: "Gone", InstallLocation: path.join(install, "nope-xyz") },
				noArt,
			),
		).toBeUndefined();
		// No AppName at all is not an entry.
		expect(
			entryFromManifest({ InstallLocation: install }, noArt),
		).toBeUndefined();
	});

	test("keeps a game whose install dir exists but may not be read", () => {
		// A folder outside Program Files is denied inside the plugin's AppContainer. A parent
		// with no permissions denies the same way here.
		const locked = installDir();
		const game = path.join(locked, "Game");
		fs.mkdirSync(game);
		fs.chmodSync(locked, 0o000);
		try {
			const e = entryFromManifest(
				{ AppName: "Locked", InstallLocation: game },
				noArt,
			);
			expect(e?.detect).toEqual({ install_dir: game });
		} finally {
			fs.chmodSync(locked, 0o700);
		}
	});

	test("detect prefers a LaunchExecutable that is really there", () => {
		// Epic hands off to its own launcher and exits, so the host never owns the game's process:
		// without a detect hint the session would end the moment the shim returns.
		const install = installDir();
		fs.writeFileSync(path.join(install, "game.exe"), "x");
		const withExe = entryFromManifest(
			{ AppName: "A", InstallLocation: install, LaunchExecutable: "game.exe" },
			noArt,
		);
		expect(withExe?.detect).toEqual({
			exe: path.join(install, "game.exe"),
			install_dir: install,
		});
		// A LaunchExecutable that isn't on disk degrades to the install dir rather than naming a
		// file that does not exist.
		const missing = entryFromManifest(
			{
				AppName: "B",
				InstallLocation: install,
				LaunchExecutable: "absent.exe",
			},
			noArt,
		);
		expect(missing?.detect).toEqual({ install_dir: install });
	});

	test("art and metadata are attached by catalogItemId, and absent art is omitted", () => {
		const install = installDir();
		const art = new Map<string, CatalogItem>([
			[
				"cat1",
				{
					art: { portrait: "https://c/p.jpg" },
					description: "A blurb.",
					developer: "Studio",
				},
			],
		]);
		const hit = entryFromManifest(
			{ AppName: "A", InstallLocation: install, CatalogItemId: "cat1" },
			art,
		);
		expect(hit?.art).toEqual({ portrait: "https://c/p.jpg" });
		expect(hit?.description).toBe("A blurb.");
		expect(hit?.developer).toBe("Studio");
		// `art` is an optionalKey on the wire: omit it, never send undefined/null.
		const miss = entryFromManifest(
			{ AppName: "B", InstallLocation: install, CatalogItemId: "nope" },
			art,
		);
		expect("art" in (miss as object)).toBe(false);
	});
});

describe("the catcache art index", () => {
	const write = (value: unknown): string => {
		const f = path.join(installDir(), "catcache.bin");
		fs.writeFileSync(
			f,
			Buffer.from(JSON.stringify(value), "utf8").toString("base64"),
		);
		return f;
	};

	test("maps keyImages onto the artwork slots, wide box art doubling as header", () => {
		const f = write([
			{
				id: "cat1",
				title: "Game",
				description: "A blurb.",
				developer: "Studio",
				keyImages: [
					{ type: "DieselGameBoxTall", url: "https://c/tall.jpg" },
					{ type: "DieselGameBox", url: "https://c/wide.jpg" },
					{ type: "DieselGameBoxLogo", url: "https://c/logo.png" },
					{ type: "Thumbnail", url: "https://c/ignored.jpg" },
				],
			},
		]);
		expect(catalogIndex(f).get("cat1")).toEqual({
			art: {
				portrait: "https://c/tall.jpg",
				hero: "https://c/wide.jpg",
				logo: "https://c/logo.png",
				header: "https://c/wide.jpg",
			},
			description: "A blurb.",
			developer: "Studio",
		});
	});

	test("falls back to the offer image for the poster, and drops a title-only blurb", () => {
		const f = write([
			{
				id: "cat2",
				title: "Tool",
				description: "Tool",
				keyImages: [{ type: "OfferImageTall", url: "https://c/offer.jpg" }],
			},
		]);
		expect(catalogIndex(f).get("cat2")).toEqual({
			art: { portrait: "https://c/offer.jpg" },
		});
	});

	test("refuses non-http urls and skips items with no usable art", () => {
		// The cache is a community-reverse-engineered format under a Users-writable dir, and these
		// URLs are rendered by clients — a file:/data: value has no business reaching them.
		const f = write([
			{
				id: "bad",
				keyImages: [{ type: "DieselGameBoxTall", url: "file:///etc/passwd" }],
			},
			{ id: "empty", keyImages: [] },
		]);
		const idx = catalogIndex(f);
		expect(idx.has("bad")).toBe(false);
		expect(idx.has("empty")).toBe(false);
	});

	test("every failure path is an empty map, never a throw", () => {
		// Best-effort by design: the format can lag a fresh install, and a title with no art is a
		// far better outcome than a scan that dies.
		expect(catalogIndex(path.join(installDir(), "absent.bin")).size).toBe(0);
		const garbage = path.join(installDir(), "catcache.bin");
		fs.writeFileSync(garbage, "not base64 at all !!!");
		expect(catalogIndex(garbage).size).toBe(0);
		// Valid base64 that isn't a JSON array.
		const notArray = path.join(installDir(), "catcache.bin");
		fs.writeFileSync(
			notArray,
			Buffer.from(JSON.stringify({ nope: true }), "utf8").toString("base64"),
		);
		expect(catalogIndex(notArray).size).toBe(0);
	});
});

describe("the launcher tile", () => {
	test("is published only when switched on", () => {
		// Off by default: a host older than 0.38 refuses the whole sync over an unknown value.
		expect(launcherEntries({})).toEqual([]);
		const [tile] = launcherEntries({ launcher: true });
		expect(tile?.role).toBe("launcher");
		expect(tile?.icon).toBe("epic");
		expect(tile?.launch).toEqual({ kind: "launcher_ui", value: "epic" });
	});
});
