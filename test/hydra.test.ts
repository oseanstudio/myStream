// Hydra's records against the entries and download rows the host gets.
import { describe, expect, test } from "bun:test";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import {
	type DownloadMemory,
	downloadChanges,
	findDb,
	type HydraDownload,
	type HydraGame,
	type HydraLibrary,
	isNeo,
	type Launchers,
	launcherEntries,
	metaOf,
	ratingsOf,
	readableDbs,
	readDownloads,
	readLibrary,
	type Seen,
	stampOf,
	startRefusal,
	toEntries,
} from "../src/hydra.js";

const FIXTURE = path.join(import.meta.dir, "fixtures", "hydra-db");
const linux: Launchers = {
	platform: "linux",
	neo: false,
	linkIsOld: false,
};
const windows: Launchers = { ...linux, platform: "win32" };
const byId = (launchers = linux) =>
	new Map(
		toEntries(readLibrary(FIXTURE), launchers).map((e) => [e.external_id, e]),
	);

describe("entries", () => {
	test("lists installed titles and the ones Hydra is downloading", () => {
		expect([...byId().keys()].sort()).toEqual([
			"custom:6f1c3d52-8a1e-4f7b-9d2e-1a2b3c4d5e6f",
			"launchbox:okami-ps2",
			"steam:1086940",
			"steam:1091500",
			"steam:1245620",
			"steam:292030",
			"steam:367520",
			"steam:620",
		]);
	});

	test("an installed Windows game runs through Hydra and is found by its folder and umu id", () => {
		expect(byId().get("steam:1091500")).toEqual({
			age_ratings: ["ESRB M", "PEGI 18", "USK 18"],
			external_id: "steam:1091500",
			title: "Cyberpunk 2077",
			launch: {
				kind: "exec",
				value: "open",
				args: [
					{ name: "shop", value: "steam" },
					{ name: "game", value: "1091500" },
				],
			},
			art: {
				portrait: "https://cdn.example/1091500/cover.jpg",
				hero: "https://cdn.example/1091500/hero.jpg",
				logo: "https://cdn.example/1091500/logo.png",
				header: "https://cdn.example/1091500/library_600x900.jpg",
			},
			platform: "PC",
			ids: { steam: "1091500" },
			detect: {
				install_dir: "/home/deck/Games/Hydra/Cyberpunk 2077",
				exe: "/home/deck/Games/Hydra/Cyberpunk 2077/bin/x64/Cyberpunk2077.exe",
				env_marker: { key: "GAMEID", value: "umu-1091500" },
			},
		} as ReturnType<typeof toEntries>[number]);
	});

	test("a native game without Hydra's art falls back to Steam's", () => {
		const portal = byId().get("steam:620");
		expect(portal?.art?.portrait).toBe(
			"https://cdn.cloudflare.steamstatic.com/steam/apps/620/library_600x900.jpg",
		);
		expect(portal?.detect).toEqual({
			install_dir: "/home/deck/Games/Portal 2",
			exe: "/home/deck/Games/Portal 2/portal2.sh",
		});
	});

	test("a title still downloading is missing, with its size", () => {
		const knight = byId().get("steam:367520");
		expect(knight?.install).toEqual({ state: "missing", size_bytes: 9e9 });
		expect(knight?.detect).toBeUndefined();
	});

	test("a custom game has no store art, a classic keeps its system", () => {
		const custom = byId().get("custom:6f1c3d52-8a1e-4f7b-9d2e-1a2b3c4d5e6f");
		expect(custom?.art).toEqual({
			portrait: null,
			hero: null,
			logo: null,
			header: null,
		});
		expect(custom?.ids).toBeUndefined();
		const okami = byId().get("launchbox:okami-ps2");
		expect(okami?.platform).toBe("Sony PlayStation 2");
		const rom = okami?.detect?.exe ?? "";
		expect(okami?.detect).toEqual({
			install_dir: "/home/deck/ROMs/ps2",
			exe: rom,
		});
		expect(path.dirname(rom)).toBe("/home/deck/ROMs/ps2");
	});

	test("the template follows the install", () => {
		const template = (launchers: Launchers) =>
			byId(launchers).get("steam:620")?.launch?.value;
		expect(template(windows)).toBe("open-windows");
		expect(byId(windows).get("steam:1091500")?.detect?.env_marker).toBe(
			undefined,
		);
		expect(template({ ...linux, neo: true })).toBe("open");
		expect(template({ ...linux, linkIsOld: true })).toBe("open");
		expect(template({ ...linux, neo: true, linkIsOld: true })).toBe("run");
	});
});

test("games Steam installed can be left out, a Steam title Hydra downloaded stays", () => {
	const library = libraryOf([
		{
			shop: "steam",
			objectId: "620",
			executablePath: "/mnt/b/SteamLibrary/steamapps/common/Portal 2/portal2",
		},
		{
			shop: "steam",
			objectId: "570",
			executablePath: "D:\\Steam\\SteamApps\\common\\dota 2\\dota2.exe",
		},
		{ shop: "steam", objectId: "400", executablePath: "/games/Portal/hl2.exe" },
	]);
	const ids = (steamGames?: boolean) =>
		toEntries(library, linux, steamGames).map((e) => e.external_id);
	expect(ids()).toEqual(["steam:620", "steam:570", "steam:400"]);
	expect(ids(false)).toEqual(["steam:400"]);
});

/** A library of installed games, each `{ shop, objectId, … }`. */
const libraryOf = (
	games: HydraGame[],
	more: Partial<HydraLibrary> = {},
): HydraLibrary => ({
	games: new Map(
		games.map((g) => [
			`${g.shop}:${g.objectId}`,
			{ executablePath: "/games/x/x.exe", ...g },
		]),
	),
	downloads: new Map(),
	assets: new Map(),
	artwork: new Map(),
	pages: new Map(),
	...more,
});

describe("Hydra 5 records", () => {
	test("a title hidden in Hydra stays out, under either version's name", () => {
		const ids = toEntries(
			libraryOf([
				{ shop: "steam", objectId: "1", isConcealed: true },
				{ shop: "steam", objectId: "2", isHidden: true },
				{ shop: "steam", objectId: "3", isConcealed: false },
			]),
			linux,
		).map((e) => e.external_id);
		expect(ids).toEqual(["steam:3"]);
	});

	test("the player's own picture comes before the store's", () => {
		const assets = new Map([
			["steam:1", { coverImageUrl: "https://s/c.jpg" }],
			["steam:2", { coverImageUrl: "https://s/c.jpg" }],
			["steam:3", { libraryImageUrl: "https://s/wide.jpg" }],
		]);
		const art = toEntries(
			libraryOf(
				[
					{
						shop: "steam",
						objectId: "1",
						customCoverImageUrl:
							"local:/home/deck/.config/hydralauncher-native/Assets/a b.png",
					},
					{
						shop: "steam",
						objectId: "2",
						customCoverImageUrl: "local:/home/deck/cover.webm",
					},
					{ shop: "steam", objectId: "3" },
				],
				{
					assets,
					artwork: new Map([
						["steam:2", { selected: { grid: { url: "https://sgdb/p.png" } } }],
					]),
				},
			),
			linux,
		).map((e) => e.art);
		expect(art[0]?.portrait).toBe(
			"file:///home/deck/.config/hydralauncher-native/Assets/a%20b.png",
		);
		expect(art[1]?.portrait).toBe("https://sgdb/p.png");
		// A wide picture is the header, never the cover of a game Steam has one for.
		expect(art[2]?.portrait).toContain("/3/library_600x900.jpg");
		expect(art[2]?.header).toBe("https://s/wide.jpg");
	});

	test("an Epic game matched to Steam takes its art and page from there", () => {
		const [epic] = toEntries(
			libraryOf(
				[
					{
						shop: "epic",
						objectId: "Sugar",
						catalogueGame: { shop: "steam", objectId: "252950" },
					},
				],
				{ pages: new Map([["steam:252950", { developer: "Psyonix" }]]) },
			),
			linux,
		);
		expect(epic?.external_id).toBe("epic:Sugar");
		expect(epic?.developer).toBe("Psyonix");
		expect(epic?.art?.portrait).toContain("/252950/library_600x900.jpg");
		expect(epic?.ids).toBeUndefined();
	});
});

describe("store pages", () => {
	test("give a blurb, its makers, the year and the genres as plain text", () => {
		expect(
			metaOf({
				short_description: "Fast &amp; loud<br>It&#39;s &quot;fun&quot;",
				about_the_game: "<h1>Long</h1>",
				developers: ["A", "B"],
				publishers: ["C"],
				release_date: { coming_soon: false, date: "10. Dez. 2020" },
				genres: [{ id: "1", description: "Action" }],
			}),
		).toEqual({
			description: 'Fast & loud It\'s "fun"',
			developer: "A, B",
			publisher: "C",
			release_year: 2020,
			genres: ["Action"],
		});
	});

	test("a classics page keeps its blurb and genres under other names", () => {
		expect(
			metaOf({
				short_description: "",
				about_the_game: "A wolf paints.",
				platform: "Sony Playstation 2",
				release_date: { date: "2006-04-20T00:00:00" },
				genres: [{ id: "0", name: "Adventure" }],
			}),
		).toEqual({
			platform: "Sony Playstation 2",
			description: "A wolf paints.",
			release_year: 2006,
			genres: ["Adventure"],
		});
	});

	test("a page in any other shape says nothing", () => {
		expect(
			metaOf({ developers: "A", genres: [null, 3], release_date: null }),
		).toEqual({});
	});
});

describe("Hydra's data folder", () => {
	/** A home folder with one `hydra-db` per name, each last written at its time. */
	const home = (dbs: Record<string, number>) => {
		const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hydra-home-"));
		for (const [name, at] of Object.entries(dbs)) {
			const db = path.join(dir, name, "hydra-db");
			fs.mkdirSync(db, { recursive: true });
			fs.writeFileSync(path.join(db, "000003.log"), "");
			fs.utimesSync(path.join(db, "000003.log"), at, at);
		}
		const was = process.env.XDG_CONFIG_HOME;
		process.env.XDG_CONFIG_HOME = dir;
		return {
			dir,
			[Symbol.dispose]() {
				if (was === undefined) delete process.env.XDG_CONFIG_HOME;
				else process.env.XDG_CONFIG_HOME = was;
				fs.rmSync(dir, { recursive: true, force: true });
			},
		};
	};
	const NOW = Date.now() / 1000 + 3600;

	test("the one written last is in use, either way round", () => {
		for (const [neo, old] of [
			[NOW, NOW - 60],
			[NOW - 60, NOW],
		] as const) {
			using box = home({ "hydralauncher-native": neo, hydralauncher: old });
			const db = findDb({});
			expect(isNeo(db)).toBe(neo > old);
			expect(db?.startsWith(box.dir)).toBe(true);
			expect(readableDbs({}).slice(0, 2)).toHaveLength(2);
		}
	});

	test("a configured folder wins over a newer one", () => {
		using box = home({ "hydralauncher-native": NOW, mine: NOW - 60 });
		expect(findDb({ dataDir: path.join(box.dir, "mine") })).toBe(
			path.join(box.dir, "mine", "hydra-db"),
		);
	});

	test("the stamp moves with a write", () => {
		using box = home({ "hydralauncher-native": NOW });
		const db = path.join(box.dir, "hydralauncher-native", "hydra-db");
		const before = stampOf(db);
		expect(stampOf(db)).toBe(before);
		fs.appendFileSync(path.join(db, "000003.log"), "x");
		expect(stampOf(db)).not.toBe(before);
	});
});

describe("launcher tiles", () => {
	test("the window opens by link, Big Picture through the host", () => {
		const ids = (launchers: Launchers) =>
			launcherEntries({}, launchers).map(
				(e) =>
					`${e.external_id}:${e.launch?.kind}:${e.launch?.value}:${e.detect?.process_name}`,
			);
		expect(ids(linux)).toEqual([
			"launcher:exec:window:hydralauncher",
			"big-picture:launcher_ui:hydra-big-picture:hydralauncher",
		]);
		expect(ids({ ...linux, neo: true, linkIsOld: true })).toEqual([
			"launcher:exec:run-window:hydra",
			"big-picture:launcher_ui:hydra-big-picture:hydra",
		]);
		expect(ids({ ...windows, neo: true })).toEqual([
			"launcher:exec:window-windows:Hydra Neo.exe",
			"big-picture:launcher_ui:hydra-big-picture:Hydra Neo.exe",
		]);
		expect(
			launcherEntries({ launcher: false, bigPicture: false }, linux),
		).toEqual([]);
	});

	test("every template an entry names is in the manifest", () => {
		const manifest = JSON.parse(
			fs.readFileSync(path.join(import.meta.dir, "..", "package.json"), "utf8"),
		).punktfunk;
		for (const launchers of [
			linux,
			windows,
			{ ...linux, neo: true, linkIsOld: true },
		]) {
			for (const e of [
				...toEntries(readLibrary(FIXTURE), launchers),
				...launcherEntries({}, launchers),
			]) {
				if (e.launch?.kind === "exec") {
					expect(manifest.exec).toHaveProperty(e.launch.value);
				}
			}
		}
	});
});

describe("downloads", () => {
	const states = (rows: ReturnType<typeof downloadChanges>) =>
		rows.map(
			(r) => `${r.externalId} ${r.state}${r.phase ? ` (${r.phase})` : ""}`,
		);

	test("first read reports what is running, not what finished earlier", () => {
		const memory: DownloadMemory = new Map();
		expect(states(downloadChanges(readDownloads(FIXTURE), memory, 0))).toEqual([
			"steam:367520 downloading",
			"steam:1245620 installing (Extracting 50%)",
			"steam:1086940 queued",
		]);
	});

	test("a download Hydra stops writing reads as paused; finishing and vanishing send once", () => {
		const memory: DownloadMemory = new Map();
		const read = readDownloads(FIXTURE);
		downloadChanges(read, memory, 0);
		expect(states(downloadChanges(read, memory, 31_000))).toEqual([
			"steam:367520 paused (Hydra isn't running)",
		]);

		const knight = read.get("steam:367520") as Seen<HydraDownload>;
		const next = new Map(read);
		next.set("steam:367520", {
			seq: knight.seq + 1,
			record: { ...knight.record, status: "complete", bytesDownloaded: 9e9 },
		});
		next.delete("steam:1086940");
		expect(states(downloadChanges(next, memory, 32_000))).toEqual([
			"steam:367520 done",
			"steam:1086940 cancelled",
		]);
		expect(downloadChanges(next, memory, 33_000)).toEqual([]);
	});

	test("start waits on a running download and explains everything else", () => {
		const row = (
			state: "downloading" | "paused" | "done" | "failed",
			phase?: string,
		) => ({
			externalId: "steam:1",
			state,
			doneBytes: 0,
			...(phase ? { phase } : {}),
		});
		const missing = { shop: "steam", objectId: "1" };
		expect(startRefusal(missing, row("downloading"))).toBeUndefined();
		expect(
			startRefusal(missing, row("paused", "Hydra isn't running")),
		).toContain("Hydra isn't running");
		expect(startRefusal(missing, row("paused"))).toContain("paused in Hydra");
		expect(startRefusal(missing, row("failed"))).toContain("Retry it in Hydra");
		expect(startRefusal(missing, row("done"))).toContain(
			"which file starts the game",
		);
		expect(
			startRefusal({ ...missing, executablePath: "/g/game" }, row("done")),
		).toContain("just finished");
		expect(startRefusal(missing, undefined)).toContain("Pick a download");
	});
});

describe("age ratings", () => {
	test("come from the store page Hydra keeps for a library game", () => {
		expect(byId().get("steam:1091500")).toHaveProperty("age_ratings");
		expect(byId().get("steam:620")).not.toHaveProperty("age_ratings");
	});

	test("Steam's E10 is the ESRB's E10+", () => {
		expect(ratingsOf({ esrb: { rating: "e10" }, usk: { rating: "" } })).toEqual(
			["ESRB E10+"],
		);
		expect(ratingsOf(undefined)).toEqual([]);
		// "Early childhood", which the host has no name for.
		expect(
			ratingsOf({ esrb: { rating: "ec" }, pegi: { rating: "3" } }),
		).toEqual(["PEGI 3"]);
	});
});
