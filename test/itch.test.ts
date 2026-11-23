// The itch-specific half: which caves become entries, which executable is picked per platform,
// and what the host gets back at launch time. Everything else this plugin does is the kit's.
import { Database } from "bun:sqlite";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import {
	accessHint,
	deniedDatabase,
	installRoot,
	launcherEntries,
	pickCandidate,
	scanDb,
	wantedDbDirs,
	wantedDirs,
} from "../src/plugin.js";

// A throwaway butler.db beside a real install location: the scan requires each executable to
// EXIST, so a fixture of pure rows would report nothing and pass vacuously.
let root: string;
let location: string;
let db: string;
let oldDb: string;

const verdict = (...candidates: object[]) =>
	JSON.stringify({ basePath: "", candidates });

const files = [
	"quail/Quail.x86",
	"quail/Quail.x86_64",
	"quail/Quail.exe",
	"quail/Quail.app/Contents/MacOS/Quail",
	"custom/winonly.exe",
	"web/index.html",
	"tool/tool",
];

beforeAll(() => {
	root = fs.mkdtempSync(path.join(os.tmpdir(), "pf-itch-"));
	location = path.join(root, "apps");
	for (const f of files) {
		fs.mkdirSync(path.dirname(path.join(location, f)), { recursive: true });
		fs.writeFileSync(path.join(location, f), "bin");
	}

	db = path.join(root, "butler.db");
	const d = new Database(db);
	d.exec(
		"CREATE TABLE install_locations (id TEXT PRIMARY KEY, path TEXT);" +
			"CREATE TABLE games (id INTEGER PRIMARY KEY, title TEXT, url TEXT, " +
			"classification TEXT, cover_url TEXT, still_cover_url TEXT);" +
			"CREATE TABLE caves (id TEXT PRIMARY KEY, game_id INTEGER, " +
			"install_location_id TEXT, install_folder_name TEXT, " +
			"custom_install_folder TEXT, verdict TEXT, installed_at DATETIME);",
	);
	d.run("INSERT INTO install_locations VALUES ('loc', ?)", [location]);
	const game = d.prepare(
		"INSERT INTO games VALUES (?, ?, 'https://x.itch.io/g', ?, ?, ?)",
	);
	game.run(
		1,
		"Quail",
		"game",
		"https://img.itch.zone/q.png",
		"https://img.itch.zone/q-still.png",
	);
	// Plain-http art is not loadable by a client and must be dropped.
	game.run(2, "Win Only", "game", "http://img.itch.zone/w.png", null);
	game.run(3, "Web Thing", "game", "https://img.itch.zone/web.png", null);
	game.run(4, "Level Editor", "tool", "https://img.itch.zone/t.png", null);
	game.run(5, "Gone Game", "game", null, null);
	game.run(6, "Escape Artist", "game", null, null);
	const cave = d.prepare("INSERT INTO caves VALUES (?, ?, ?, ?, ?, ?, NULL)");
	// The 32-bit build is listed first: the amd64 preference must beat list order.
	cave.run(
		"c-quail",
		1,
		"loc",
		"quail",
		"",
		verdict(
			{ path: "Quail.x86", flavor: "linux", arch: "386" },
			{ path: "Quail.x86_64", flavor: "linux", arch: "amd64" },
			{ path: "Quail.exe", flavor: "windows", arch: "amd64" },
			{ path: "Quail.app", flavor: "app-macos", arch: "universal" },
		),
	);
	// A custom install folder with a dangling install location: the folder wins.
	cave.run(
		"c-win",
		2,
		"nope",
		"",
		path.join(location, "custom"),
		verdict({ path: "winonly.exe", flavor: "windows" }),
	);
	cave.run(
		"c-web",
		3,
		"loc",
		"web",
		"",
		verdict({ path: "index.html", flavor: "html" }),
	);
	cave.run(
		"c-tool",
		4,
		"loc",
		"tool",
		"",
		verdict({ path: "tool", flavor: "linux" }),
	);
	cave.run(
		"c-gone",
		5,
		"loc",
		"gone",
		"",
		verdict({ path: "gone", flavor: "linux" }),
	);
	// The path resolves to a file that exists (this very database) — only confinement refuses it.
	cave.run(
		"c-escape",
		6,
		"loc",
		"quail",
		"",
		verdict({ path: "../../butler.db", flavor: "linux" }),
	);
	d.close();

	// An older butler schema: no custom folder, no classification, no still cover.
	oldDb = path.join(root, "old.db");
	const o = new Database(oldDb);
	o.exec(
		"CREATE TABLE install_locations (id TEXT PRIMARY KEY, path TEXT);" +
			"CREATE TABLE games (id INTEGER PRIMARY KEY, title TEXT, cover_url TEXT);" +
			"CREATE TABLE caves (id TEXT PRIMARY KEY, game_id INTEGER, " +
			"install_location_id TEXT, install_folder_name TEXT, verdict TEXT);",
	);
	o.run("INSERT INTO install_locations VALUES ('loc', ?)", [location]);
	o.run("INSERT INTO games VALUES (1, 'Quail', 'https://img.itch.zone/q.png')");
	o.run("INSERT INTO caves VALUES ('c-quail', 1, 'loc', 'quail', ?)", [
		verdict({ path: "Quail.x86_64", flavor: "linux" }),
	]);
	o.close();
});

afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

describe("scanDb", () => {
	test("on Linux lists the one cave with a native Linux binary", () => {
		// Each exclusion is a distinct real case: Windows-only, browser game, a tool, an install
		// folder that is gone, and a candidate path escaping its install dir.
		const got = scanDb(db, "linux");
		expect(got.map((e) => e.external_id)).toEqual(["c-quail"]);
		expect(got[0]).toEqual({
			external_id: "c-quail",
			title: "Quail",
			launch: {
				kind: "exec",
				value: "game",
				args: [
					{ name: "exe", value: path.join(location, "quail", "Quail.x86_64") },
					{ name: "dir", value: path.join(location, "quail") },
				],
			},
			detect: {
				install_dir: path.join(location, "quail"),
				exe: path.join(location, "quail", "Quail.x86_64"),
			},
			// The still cover is the poster; the landscape cover is the header and the hero.
			art: {
				portrait: "https://img.itch.zone/q-still.png",
				header: "https://img.itch.zone/q.png",
				hero: "https://img.itch.zone/q.png",
			},
			platform: "PC",
		});
	});

	test("on Windows picks the .exe, honours a custom install folder, drops http art", () => {
		const got = scanDb(db, "windows");
		expect(got.map((e) => e.external_id)).toEqual(["c-quail", "c-win"]);
		expect(got[0]?.detect?.exe).toBe(path.join(location, "quail", "Quail.exe"));
		expect(got[1]?.detect).toEqual({
			install_dir: path.join(location, "custom"),
			exe: path.join(location, "custom", "winonly.exe"),
		});
		expect(got[1]?.art).toBeUndefined();
	});

	test("on macOS opens the app bundle and watches its install dir", () => {
		const got = scanDb(db, "macos");
		expect(got.map((e) => e.external_id)).toEqual(["c-quail"]);
		expect(got[0]?.launch).toEqual({
			kind: "exec",
			value: "app",
			args: [{ name: "app", value: path.join(location, "quail", "Quail.app") }],
		});
		expect(got[0]?.detect).toEqual({
			install_dir: path.join(location, "quail"),
		});
	});

	test("degrades to fewer fields on an older schema", () => {
		const got = scanDb(oldDb, "linux");
		expect(got.map((e) => e.external_id)).toEqual(["c-quail"]);
		expect(got[0]?.art).toEqual({
			portrait: "https://img.itch.zone/q.png",
			header: "https://img.itch.zone/q.png",
			hero: "https://img.itch.zone/q.png",
		});
	});

	test("a missing database is an empty library", () => {
		expect(scanDb(path.join(root, "none.db"), "linux")).toEqual([]);
	});
});

describe("pickCandidate", () => {
	test("falls back to the platform's script flavor, never to a runtime-bound one", () => {
		const v = verdict(
			{ path: "game.love", flavor: "love" },
			{ path: "game.jar", flavor: "jar" },
			{ path: "run.sh", flavor: "script" },
			{ path: "run.bat", flavor: "windows-script" },
		);
		expect(pickCandidate(v, "linux")).toBe("run.sh");
		expect(pickCandidate(v, "windows")).toBe("run.bat");
		expect(
			pickCandidate(verdict({ path: "game.jar", flavor: "jar" }), "linux"),
		).toBeUndefined();
	});

	test("on macOS takes an app bundle, then a bare binary, then a script", () => {
		const app = { path: "Game.app", flavor: "app-macos" };
		const bin = { path: "game", flavor: "macos", arch: "arm64" };
		const sh = { path: "run.sh", flavor: "script" };
		expect(pickCandidate(verdict(sh, bin, app), "macos")).toBe("Game.app");
		expect(pickCandidate(verdict(sh, bin), "macos")).toBe("game");
		expect(pickCandidate(verdict(sh), "macos")).toBe("run.sh");
		expect(
			pickCandidate(verdict({ path: "g.exe", flavor: "windows" }), "macos"),
		).toBeUndefined();
	});

	test("a malformed or missing verdict yields nothing", () => {
		expect(pickCandidate("{not json", "linux")).toBeUndefined();
		expect(pickCandidate(null, "linux")).toBeUndefined();
		expect(
			pickCandidate(JSON.stringify({ candidates: [null] }), "linux"),
		).toBeUndefined();
	});
});

describe("launch", () => {
	test("publishes the executable and its install dir, not a command", () => {
		const quail = scanDb(db, "linux").find((e) => e.external_id === "c-quail");
		expect(quail?.launch).toEqual({
			kind: "exec",
			value: "game",
			args: [
				{ name: "exe", value: path.join(location, "quail", "Quail.x86_64") },
				{ name: "dir", value: path.join(location, "quail") },
			],
		});
		const win = scanDb(db, "windows").find((e) => e.external_id === "c-quail");
		expect(win?.launch?.args?.[0]).toEqual({
			name: "exe",
			value: path.join(location, "quail", "Quail.exe"),
		});
	});

	test("a cave with no candidate for this platform is never published", () => {
		// Published on Windows only: the Linux scan never names it, so Linux cannot run it.
		const ids = scanDb(db, "linux").map((e) => e.external_id);
		expect(ids).not.toContain("c-win");
		expect(ids).not.toContain("c-nope");
	});
});

describe("folder requests", () => {
	test("name the database directory and the folder holding launchable installs", () => {
		// Both caves sit in one install location, so one grant covers them.
		const dirs = wantedDbDirs(db, "windows");
		expect(dirs).toEqual([location]);
		expect(installRoot(path.join(os.homedir(), "Quail"))).toBe(
			path.join(os.homedir(), "Quail"),
		);
		const hostDirs = wantedDbDirs(
			db,
			process.platform === "win32" ? "windows" : "linux",
		);
		expect(wantedDirs({ databasePath: db })).toEqual(
			expect.arrayContaining([path.dirname(db), ...hostDirs]),
		);
	});
});

describe("an unreadable database", () => {
	// itch used to report this as "not installed": scan returned [] and detect said absent, so the
	// operator saw silence where an access request was all that was missing.
	test("is told apart from an absent one", () => {
		const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pf-itch-denied-"));
		const db = path.join(dir, "butler.db");
		fs.writeFileSync(db, "x");

		expect(deniedDatabase({ databasePath: db })).toBeUndefined();
		expect(
			deniedDatabase({ databasePath: path.join(dir, "absent.db") }),
		).toBeUndefined();

		// Root ignores the mode bits, so it cannot observe a denial.
		if (process.platform === "win32" || process.getuid?.() === 0) return;
		fs.chmodSync(dir, 0o000);
		try {
			expect(deniedDatabase({ databasePath: db })).toBe(db);
		} finally {
			fs.chmodSync(dir, 0o700);
		}
	});

	test("the hint points at the console request", () => {
		const hint = accessHint(
			"C:\\Users\\e\\AppData\\Roaming\\itch\\db\\butler.db",
		);
		expect(hint).toContain("butler.db");
		expect(hint).toContain("console");
		expect(hint).not.toContain("icacls");
	});
});

test("the launcher tile is on unless switched off", () => {
	expect(launcherEntries({ launcher: false })).toEqual([]);
	const [tile] = launcherEntries({});
	expect(tile?.role).toBe("launcher");
	expect(tile?.launch).toEqual({ kind: "launcher_ui", value: "itch" });
});
