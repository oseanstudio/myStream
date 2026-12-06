// The Epic-specific half. Everything else this plugin does (claiming the store, reconciling,
// serving __config, the CLI verbs) is the kit's and is tested there; the real end-to-end proof is
// `punktfunk-plugin-epic parity --compare`, run on a Windows box with Epic actually installed.
import { describe, expect, test } from "bun:test";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { Effect } from "effect";
import {
	type CatalogItem,
	catalogIndex,
	defaultDataDir,
	detectLauncher,
	entryFromInstallation,
	entryFromManifest,
	expandEnv,
	launcherCatalogIndex,
	launcherEntries,
	launcherRoots,
	liveInstallations,
	missingProvesGone,
	scanLaunchers,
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

	test("drops engine components, non-launchable addons, hidden content, and stale installs", () => {
		const install = installDir();
		// An exclusion list rather than a positive `games` match, which drops legitimate titles.
		// Fortnite's content packs as a classic launcher writes them: only `hidden`.
		expect(
			entryFromManifest(
				{
					AppName: "94bc5ec13f8f438c97fdbef3e9019e27",
					DisplayName: "LEGO® Fortnite content",
					InstallLocation: install,
					AppCategories: ["hidden"],
				},
				noArt,
			),
		).toBeUndefined();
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
			title: "Game",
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
			title: "Tool",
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
	test("is published unless switched off", () => {
		expect(launcherEntries({ launcher: false })).toEqual([]);
		const [tile] = launcherEntries({});
		expect(tile?.role).toBe("launcher");
		expect(tile?.icon).toBe("epic");
		expect(tile?.launch).toEqual({ kind: "launcher_ui", value: "epic" });
	});
});

describe("detecting the launcher", () => {
	/** `<root>/Data[/Manifests]`, the shape Epic keeps under %ProgramData%\Epic\EpicGamesLauncher. */
	const dataDir = (withManifests: boolean): string => {
		const data = path.join(installDir(), "Data");
		fs.mkdirSync(path.join(data, withManifests ? "Manifests" : "Catalog"), {
			recursive: true,
		});
		return data;
	};
	const detect = (dir: string, roots: string[] = []) =>
		Effect.runPromise(detectLauncher({ dataDir: dir }, roots));

	test("a Manifests folder means the launcher is here", async () => {
		expect(await detect(dataDir(true))).toBe(true);
	});

	test("macOS keeps the Data folder in Application Support", () => {
		expect(defaultDataDir("darwin", "/Users/a")).toBe(
			"/Users/a/Library/Application Support/Epic/EpicGamesLauncher/Data",
		);
	});

	test("a Data folder without Manifests, or none at all, means it is not", async () => {
		expect(await detect(dataDir(false))).toBe(false);
		expect(await detect(path.join(installDir(), "nope"))).toBe(false);
	});

	test("the new launcher's folder alone means it is here", async () => {
		const nope = path.join(installDir(), "nope");
		expect(await detect(nope, [installDir()])).toBe(true);
		expect(await detect(nope, [path.join(installDir(), "absent")])).toBe(false);
	});

	test("Linux never had the classic launcher", () => {
		expect(defaultDataDir("linux", "/home/a")).toBeUndefined();
	});

	// `isDir` folded this into "absent", which is how a closed folder read as "not installed".
	test.skipIf(process.platform === "win32" || process.getuid?.() === 0)(
		"a Manifests folder the runner may not open still means it is here",
		async () => {
			const data = dataDir(true);
			const closed = path.dirname(data);
			fs.chmodSync(closed, 0o000);
			try {
				expect(await detect(data)).toBe(true);
			} finally {
				fs.chmodSync(closed, 0o755);
			}
		},
	);

	test("the Data folder may be typed with %VARS%, as the console form invites", async () => {
		const data = dataDir(true);
		process.env.PF_EPIC_TEST_ROOT = path.dirname(data);
		try {
			expect(expandEnv("%PF_EPIC_TEST_ROOT%/Data")).toBe(data);
			expect(expandEnv("%pf_epic_test_root%/Data")).toBe(data);
			expect(await detect("%PF_EPIC_TEST_ROOT%/Data")).toBe(true);
			// An unset variable stays as typed, so the folder reads as missing rather than guessed.
			expect(expandEnv("%PF_EPIC_UNSET%/Data")).toBe("%PF_EPIC_UNSET%/Data");
		} finally {
			delete process.env.PF_EPIC_TEST_ROOT;
		}
	});
});

/** A new-launcher record in the shape `installations.jsonl` holds it. */
const record = (
	over: Record<string, unknown> = {},
): Record<string, unknown> => ({
	installationId: "AAAA",
	complete: true,
	dir: installDir(),
	platform: "Windows",
	namespace: "ns1",
	itemId: "item1",
	artifactId: "art1",
	version: "1.0",
	launchCommand: "",
	launchExecutable: "game.exe",
	...over,
});
const jsonl = (...rows: unknown[]): string =>
	`${[{ version: 1, writtenAt: "2026-10-14T16:28:27Z", entries: 0 }, ...rows]
		.map((r) => JSON.stringify(r))
		.join("\n")}\n`;

describe("the new launcher's log", () => {
	test("the last line per install wins, a deleted line removes it, the header and junk fall out", () => {
		const text = `${jsonl(
			{ installationId: "A", complete: false, artifactId: "x" },
			{ installationId: "B", complete: true, artifactId: "b" },
			{ installationId: "A", complete: true, artifactId: "x" },
			{ installationId: "B", deleted: true },
		)}not json\nnull\n{"installationId":7}\n`;
		expect(liveInstallations(text)).toEqual([
			{ installationId: "A", complete: true, artifactId: "x" },
		]);
	});

	test("reads the file as the launcher itself wrote it", () => {
		// The shape 0.108.0 rewrote a log into at start: the header counts every line, an
		// incomplete record stays live, and the tombstone for C comes last.
		const games = installDir();
		for (const g of ["A", "B", "C", "D"]) fs.mkdirSync(path.join(games, g));
		const at = (g: string) => JSON.stringify(path.join(games, g));
		const text = [
			'{"version":1,"writtenAt":"2026-10-31T21:50:34Z","entries":5}',
			`{"installationId":"A1","complete":true,"dir":${at("A")},"platform":"Windows","namespace":"740ba4a6fbed4062a9c43d52c5996b0b","itemId":"ba72ad8df75e4917bfc9655f583b171f","artifactId":"487bfeacfebe4d2a921b0b1478ad6625","version":"1.1.18","tags":[""],"sidecar":{"revision":1,"deploymentId":"83f75f82b3f04d6c8e3f02835d017ce1"},"launchCommand":"","launchExecutable":"Nova Lands.exe","writtenAt":"2026-10-14T16:28:31Z"}`,
			`{"installationId":"B2","complete":false,"dir":${at("B")},"platform":"Windows","namespace":"nsB","itemId":"itemB","artifactId":"artB","pendingVersion":"1.0","pendingTags":[""],"sidecar":{"revision":1,"deploymentId":"dep"},"launchCommand":"","launchExecutable":"b.exe","writtenAt":"2026-10-14T16:28:31Z"}`,
			`{"installationId":"C3","complete":true,"dir":${at("C")},"platform":"Windows","namespace":"nsC","itemId":"itemC","artifactId":"artC","version":"2.0","tags":[""],"sidecar":{"revision":1,"deploymentId":"dep"},"launchCommand":"","launchExecutable":"c.exe","writtenAt":"2026-10-14T16:28:31Z"}`,
			`{"installationId":"D4","complete":true,"dir":${at("D")},"platform":"Linux","namespace":"nsD","itemId":"itemD","artifactId":"artD","version":"3.0","tags":[""],"sidecar":{"revision":1,"deploymentId":"dep"},"launchCommand":"","launchExecutable":"d.sh","writtenAt":"2026-10-14T16:28:31Z"}`,
			'{"installationId":"C3","deleted":true,"writtenAt":"2026-10-15T10:00:00Z"}',
		].join("\n");
		const entries = liveInstallations(text).map((r) =>
			entryFromInstallation(r, noArt),
		);
		expect(entries.map((e) => e?.external_id)).toEqual([
			"487bfeacfebe4d2a921b0b1478ad6625",
			undefined, // B is still installing
			"artD",
		]);
		expect(entries[0]?.launch).toEqual({
			kind: "epic",
			value:
				"740ba4a6fbed4062a9c43d52c5996b0b:ba72ad8df75e4917bfc9655f583b171f:487bfeacfebe4d2a921b0b1478ad6625",
		});
	});

	test("a game gets the id and launch value a classic manifest gives, and the catalog's title", () => {
		const dir = installDir();
		fs.writeFileSync(path.join(dir, "Nova Lands.exe"), "x");
		const items = new Map<string, CatalogItem>([
			["item1", { title: "Nova Lands", art: { portrait: "https://c/p.jpg" } }],
		]);
		const e = entryFromInstallation(
			record({ dir, launchExecutable: "Nova Lands.exe" }),
			items,
		);
		expect(e?.external_id).toBe("art1");
		expect(e?.launch).toEqual({ kind: "epic", value: "ns1:item1:art1" });
		expect(e?.title).toBe("Nova Lands");
		expect(e?.art).toEqual({ portrait: "https://c/p.jpg" });
		expect(e?.detect).toEqual({
			exe: path.join(dir, "Nova Lands.exe"),
			install_dir: dir,
		});
		// No catalog entry: the install folder names it.
		expect(entryFromInstallation(record({ dir }), noArt)?.title).toBe(
			path.basename(dir),
		);
	});

	test("drops what is not a playable game", () => {
		const drop = (over: Record<string, unknown>) =>
			expect(entryFromInstallation(record(over), noArt)).toBeUndefined();
		drop({ complete: false }); // still installing or updating
		drop({ complete: undefined });
		drop({ parentInstallationId: "AAAA" }); // an add-on
		drop({ isFab: true });
		drop({ artifactId: "UE_5.6" });
		drop({ artifactId: undefined });
		drop({ dir: path.join(installDir(), "gone") }); // the launcher leaves stale records
	});

	test("inside the Linux sandbox a folder it can't see doesn't drop the game", () => {
		const sock = { PUNKTFUNK_MGMT_UNIX: "/run/punktfunk/host.sock" };
		expect(missingProvesGone("linux", sock)).toBe(false);
		expect(missingProvesGone("linux", {})).toBe(true);
		expect(missingProvesGone("win32", sock)).toBe(true);
		expect(missingProvesGone("darwin", sock)).toBe(true);
		const unbound = path.join(installDir(), "unbound");
		const e = entryFromInstallation(record({ dir: unbound }), noArt, false);
		expect(e?.external_id).toBe("art1");
		expect(e?.detect).toEqual({ install_dir: unbound });
	});

	test("keeps the launch value to the URI charset and the detect hint inside the install", () => {
		const bare = entryFromInstallation(record({ namespace: "a b" }), noArt);
		expect(bare?.launch).toEqual({ kind: "epic", value: "art1" });
		expect(
			entryFromInstallation(record({ artifactId: "x/../y" }), noArt),
		).toBeUndefined();
		const dir = installDir();
		const out = entryFromInstallation(
			record({ dir, launchExecutable: "../../bin/sh" }),
			noArt,
		);
		expect(out?.detect).toEqual({ install_dir: dir });
	});

	test("finds the data folder per profile on Windows, in the XDG data home on Linux, and on a Mac", () => {
		const drive = installDir();
		fs.mkdirSync(path.join(drive, "Users", "alice"), { recursive: true });
		fs.writeFileSync(path.join(drive, "Users", "desktop.ini"), "x"); // not a profile
		expect(launcherRoots("win32", "", { SystemDrive: drive })).toEqual([
			path.join(
				drive,
				"Users",
				"alice",
				"AppData",
				"Local",
				"com.epicgames.eglv2",
			),
		]);
		expect(launcherRoots("linux", "/home/me", {})).toEqual([
			"/home/me/.local/share/com.epicgames.eglv2",
		]);
		expect(launcherRoots("linux", "/home/me", { XDG_DATA_HOME: "/d" })).toEqual(
			["/d/com.epicgames.eglv2"],
		);
		// XDG ignores a relative value; so does the launcher.
		expect(launcherRoots("linux", "/home/me", { XDG_DATA_HOME: "d" })).toEqual([
			"/home/me/.local/share/com.epicgames.eglv2",
		]);
		expect(launcherRoots("darwin", "/Users/me", {})).toEqual([
			"/Users/me/Library/Application Support/com.epicgames.eglv2",
		]);
	});
});

describe("the new launcher's catalog", () => {
	/** `cache/prod/catalog-cache.json` holding `items`, keyed by catalog item id. */
	const catalogFile = (items: unknown): string => {
		const file = path.join(installDir(), "catalog-cache.json");
		fs.writeFileSync(
			file,
			JSON.stringify({ schemaVersion: 1, locale: "en-US", items }),
		);
		return file;
	};

	test("names each item and maps its keyImages, as catcache.bin does", () => {
		const index = launcherCatalogIndex(
			catalogFile({
				item1: {
					cachedAt: "2026-12-01T00:00:00Z",
					expiresAt: "2026-12-02T00:00:00Z",
					item: {
						id: "item1",
						namespace: "ns1",
						title: " Nova Lands ",
						developer: "Studio",
						keyImages: [
							{
								type: "DieselGameBoxTall",
								url: "https://c/tall.jpg",
								md5: "x",
							},
							{ type: "Thumbnail", url: "file:///etc/passwd" },
						],
					},
				},
			}),
		);
		expect(index.get("item1")).toEqual({
			title: "Nova Lands",
			developer: "Studio",
			art: { portrait: "https://c/tall.jpg" },
		});
	});

	test("anything off shape is skipped, and a bad file is an empty map", () => {
		const index = launcherCatalogIndex(
			catalogFile({
				a: null,
				b: { item: "x" },
				c: { item: { title: "No id" } },
			}),
		);
		expect(index.size).toBe(0);
		expect(launcherCatalogIndex(catalogFile([1, 2])).size).toBe(0);
		expect(launcherCatalogIndex(path.join(installDir(), "absent")).size).toBe(
			0,
		);
		const junk = path.join(installDir(), "catalog-cache.json");
		fs.writeFileSync(junk, "{not json");
		expect(launcherCatalogIndex(junk).size).toBe(0);
	});
});

describe("both launchers", () => {
	/** A classic Data folder holding one manifest per `[title, appName]`. */
	const classicData = (...games: [string, string][]): string => {
		const data = installDir();
		fs.mkdirSync(path.join(data, "Manifests"));
		for (const [title, appName] of games) {
			fs.writeFileSync(
				path.join(data, "Manifests", `${appName}.item`),
				JSON.stringify({
					AppName: appName,
					DisplayName: title,
					InstallLocation: installDir(),
					CatalogNamespace: "ns1",
					CatalogItemId: "item1",
				}),
			);
		}
		return data;
	};
	/** A new launcher's data folder holding the given records and catalog items. */
	const launcherRoot = (
		rows: Record<string, unknown>[],
		items: Record<string, unknown> = {},
	): string => {
		const root = installDir();
		fs.writeFileSync(path.join(root, "installations.jsonl"), jsonl(...rows));
		fs.mkdirSync(path.join(root, "cache", "prod"), { recursive: true });
		fs.writeFileSync(
			path.join(root, "cache", "prod", "catalog-cache.json"),
			JSON.stringify({ items }),
		);
		return root;
	};

	test("classic only: the manifests, as before", () => {
		const { entries } = scanLaunchers(
			classicData(["Fortnite", "Fortnite"]),
			[],
		);
		expect(entries.map((e) => [e.external_id, e.title])).toEqual([
			["Fortnite", "Fortnite"],
		]);
	});

	test("new only: the log's live games, named and drawn from its catalog", () => {
		const root = launcherRoot(
			[
				record({ installationId: "A", artifactId: "art1", itemId: "item1" }),
				record({ installationId: "B", artifactId: "art2", itemId: "item2" }),
				{ installationId: "B", deleted: true },
			],
			{
				item1: {
					item: {
						id: "item1",
						title: "Nova Lands",
						keyImages: [{ type: "DieselGameBoxTall", url: "https://c/t.jpg" }],
					},
				},
			},
		);
		const { entries, denied } = scanLaunchers(undefined, [root]);
		expect(entries.map((e) => [e.external_id, e.title, e.art])).toEqual([
			["art1", "Nova Lands", { portrait: "https://c/t.jpg" }],
		]);
		expect(denied).toEqual([]);
	});

	test("both: a game either one reports is listed once, under its classic title", () => {
		const root = launcherRoot([
			record({ installationId: "A", artifactId: "Fortnite" }),
			record({ installationId: "B", artifactId: "art2" }),
		]);
		const { entries } = scanLaunchers(
			classicData(["Fortnite: Battle Royale", "Fortnite"]),
			[root],
		);
		expect(entries.map((e) => e.external_id)).toEqual(["Fortnite", "art2"]);
		expect(entries[0]?.title).toBe("Fortnite: Battle Royale");
	});

	test("a new launcher folder that is not there, or has no log yet, adds nothing", () => {
		const empty = installDir();
		const { entries, denied } = scanLaunchers(undefined, [
			path.join(empty, "absent"),
			empty,
		]);
		expect(entries).toEqual([]);
		expect(denied).toEqual([]);
	});
});
