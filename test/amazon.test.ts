// The Amazon-specific half. Everything else (claiming the store, reconciling, serving __config,
// the CLI verbs) is the kit's and is tested there. The database fixtures are real SQLite files
// written with bun:sqlite, so the kit's read-only open path is exercised too.
import { Database } from "bun:sqlite";
import { describe, expect, test } from "bun:test";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import {
	deniedDatabase,
	fuelExe,
	grantHint,
	launcherEntries,
	profileDatabases,
	scanDatabase,
} from "../src/plugin.js";

const tmp = (prefix: string) => fs.mkdtempSync(path.join(os.tmpdir(), prefix));

/** A `GameInstallInfo.sqlite` whose `DbSet` has exactly these columns and rows. */
const writeDb = (
	columns: string[],
	rows: (string | number | null)[][],
	file = path.join(tmp("pf-amazon-"), "GameInstallInfo.sqlite"),
): string => {
	const db = new Database(file, { create: true });
	db.run(`CREATE TABLE DbSet (${columns.join(", ")})`);
	const insert = db.prepare(
		`INSERT INTO DbSet VALUES (${columns.map(() => "?").join(", ")})`,
	);
	for (const row of rows) insert.run(...row);
	db.close();
	return file;
};

const FULL = [
	"Id TEXT",
	"ProductTitle TEXT",
	"InstallDirectory TEXT",
	"Installed INTEGER",
	"ProductIconUrl TEXT",
];

describe("scanning GameInstallInfo.sqlite", () => {
	test("lists installed titles, sorted, with the install dir and the fuel.json exe", () => {
		const withFuel = tmp("pf-amazon-game-");
		fs.writeFileSync(
			path.join(withFuel, "fuel.json"),
			JSON.stringify({
				SchemaVersion: "1",
				Main: { Command: "bin\\Game.exe", Args: ["-nolauncher"] },
			}),
		);
		const bare = tmp("pf-amazon-game-");
		const db = writeDb(FULL, [
			["amzn1.adg.product.aaaa", "Zeta Quest", withFuel, 1, "https://x/a.png"],
			["amzn1.adg.product.bbbb", "alpha Run", bare, 1, null],
			["amzn1.adg.product.cccc", "Not Installed", bare, 0, null],
			["amzn1.adg.product.dddd", "Gone", path.join(bare, "gone"), 1, null],
		]);
		expect(scanDatabase(db)).toEqual([
			{
				external_id: "amzn1.adg.product.bbbb",
				title: "alpha Run",
				launch: { kind: "amazon", value: "amzn1.adg.product.bbbb" },
				detect: { install_dir: bare },
				platform: "PC",
			},
			{
				external_id: "amzn1.adg.product.aaaa",
				title: "Zeta Quest",
				launch: { kind: "amazon", value: "amzn1.adg.product.aaaa" },
				detect: {
					install_dir: withFuel,
					exe: path.join(withFuel, "bin", "Game.exe"),
				},
				platform: "PC",
			},
		]);
	});

	test("a schema without Installed or InstallDirectory still lists the titles", () => {
		// The point of checking `PRAGMA table_info` first: a drift costs a field, not the library.
		const db = writeDb(
			["Id TEXT", "ProductTitle TEXT"],
			[["amzn1.adg.product.eeee", "Old Schema"]],
		);
		expect(scanDatabase(db)).toEqual([
			{
				external_id: "amzn1.adg.product.eeee",
				title: "Old Schema",
				launch: { kind: "amazon", value: "amzn1.adg.product.eeee" },
				platform: "PC",
			},
		]);
		expect(scanDatabase(writeDb(["ProductTitle TEXT"], [["No Id"]]))).toEqual(
			[],
		);
	});

	test("an id the host would refuse, or an empty title, is skipped", () => {
		const dir = tmp("pf-amazon-game-");
		const db = writeDb(FULL, [
			["amzn1/../evil", "Bad Id", dir, 1, null],
			["amzn1.adg.product.ffff", "   ", dir, 1, null],
			[null, "Null Id", dir, 1, null],
		]);
		expect(scanDatabase(db)).toEqual([]);
	});

	test("a missing database is unreadable, not empty", () => {
		// `undefined` is what makes `scan` log the LocalService grant hint instead of syncing an
		// empty library in silence.
		expect(
			scanDatabase(path.join(tmp("pf-amazon-"), "nope.sqlite")),
		).toBeUndefined();
	});
});

describe("fuel.json exe resolution", () => {
	test("resolves Main.Command inside the install dir", () => {
		const install = tmp("pf-amazon-game-");
		fs.writeFileSync(
			path.join(install, "fuel.json"),
			JSON.stringify({ Main: { Command: "Game.exe" } }),
		);
		expect(fuelExe(install)).toBe(path.join(install, "Game.exe"));
	});

	test("refuses a command that escapes the install dir", () => {
		// The host watches this path as the game's process; an escape would let a crafted
		// fuel.json name an arbitrary program. Refusing beats guessing.
		const install = tmp("pf-amazon-game-");
		for (const bad of [
			"..\\..\\Windows\\System32\\calc.exe",
			"../../evil.exe",
			"C:\\Windows\\System32\\calc.exe",
			"\\Windows\\System32\\calc.exe",
			"",
		]) {
			fs.writeFileSync(
				path.join(install, "fuel.json"),
				JSON.stringify({ Main: { Command: bad } }),
			);
			expect(fuelExe(install)).toBeUndefined();
		}
	});

	test("no file, no Main, or a non-string command yields nothing", () => {
		const install = tmp("pf-amazon-game-");
		expect(fuelExe(install)).toBeUndefined();
		for (const body of ["{}", '{"Main":{"Command":5}}', "null", "not json"]) {
			fs.writeFileSync(path.join(install, "fuel.json"), body);
			expect(fuelExe(install)).toBeUndefined();
		}
	});
});

describe("user-profile discovery", () => {
	test("names every real profile's database and skips the system ones", () => {
		const users = tmp("pf-amazon-users-");
		for (const name of [
			"alice",
			"Bob",
			"Public",
			"Default",
			"Default User",
			"All Users",
		]) {
			fs.mkdirSync(path.join(users, name));
		}
		const rel = path.join(
			"AppData",
			"Local",
			"Amazon Games",
			"Data",
			"Games",
			"Sql",
			"GameInstallInfo.sqlite",
		);
		expect(profileDatabases(users).sort()).toEqual(
			[path.join(users, "alice", rel), path.join(users, "Bob", rel)].sort(),
		);
	});

	test("a users root that does not exist yields nothing", () => {
		expect(
			profileDatabases(path.join(os.tmpdir(), "pf-amazon-no-such-root")),
		).toEqual([]);
	});
});

describe("why a scan found nothing", () => {
	// "Grant this" and "Amazon Games is not installed" are different problems, and telling the
	// operator the wrong one is what made the runner's permission trap so hard to spot.
	test("an unreadable database is reported, an absent one is not", () => {
		const dir = tmp("pf-amazon-denied-");
		const db = path.join(dir, "GameInstallInfo.sqlite");
		fs.writeFileSync(db, "x");

		expect(deniedDatabase({ databasePath: db })).toBeUndefined();
		expect(
			deniedDatabase({ databasePath: path.join(dir, "absent.sqlite") }),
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

	test("the hint names the database it actually found", () => {
		const hint = grantHint(
			"C:\\Users\\e\\AppData\\Local\\Amazon Games\\x.sqlite",
		);
		expect(hint).toContain(
			"C:\\Users\\e\\AppData\\Local\\Amazon Games\\x.sqlite",
		);
		// The host's grant, which reaches the plugin's sandbox; this gets pasted verbatim.
		expect(hint).toContain(
			'punktfunk-host plugins grant amazon "C:\\Users\\e\\AppData\\Local\\Amazon Games"',
		);
	});
});

test("the launcher tile is on unless switched off", () => {
	expect(launcherEntries({ launcher: false })).toEqual([]);
	const [tile] = launcherEntries({});
	expect(tile?.role).toBe("launcher");
	expect(tile?.launch).toEqual({ kind: "launcher_ui", value: "amazon" });
});

describe("age ratings", () => {
	test("come from the product database beside the install one", () => {
		const dir = tmp("pf-amazon-game-");
		const db = writeDb(FULL, [
			["amzn1.adg.product.aaaa", "Alpha", dir, 1, null],
			["amzn1.adg.product.bbbb", "Beta", dir, 1, null],
		]);
		writeDb(
			[
				"ProductIdStr TEXT",
				"EsrbRating TEXT",
				"PegiRating TEXT",
				"UskRating TEXT",
			],
			[
				[
					"amzn1.adg.product.aaaa",
					"everyone_10_plus",
					"ages_7_and_over",
					"SIX",
				],
				// PEGI gives no 4, so that name is no rating.
				["amzn1.adg.product.bbbb", "rating_pending", "ages_4_and_over", null],
			],
			path.join(path.dirname(db), "GameProductInfo.sqlite"),
		);
		const [alpha, beta] = scanDatabase(db) ?? [];
		expect(alpha).toMatchObject({
			age_ratings: ["ESRB E10+", "PEGI 7", "USK 6"],
		});
		expect(beta).not.toHaveProperty("age_ratings");
	});

	test("a product database with other columns costs only the ratings", () => {
		const dir = tmp("pf-amazon-game-");
		const db = writeDb(FULL, [
			["amzn1.adg.product.aaaa", "Alpha", dir, 1, null],
		]);
		writeDb(
			["ProductIdStr TEXT"],
			[["amzn1.adg.product.aaaa"]],
			path.join(path.dirname(db), "GameProductInfo.sqlite"),
		);
		expect(scanDatabase(db)?.map((e) => e.title)).toEqual(["Alpha"]);
	});
});
