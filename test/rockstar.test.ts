import { describe, expect, test } from "bun:test";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { launcherEntries, titleId, toApp, toEntries } from "../src/plugin.js";

describe("title ids", () => {
	test("the id an uninstall entry names, by the host's rule", () => {
		expect(
			titleId(
				'"C:\\Program Files\\Rockstar Games\\Launcher\\uninstall.exe" -uninstall=gta5',
			),
		).toBe("gta5");
		expect(
			titleId(
				'"D:\\Rockstar\\Launcher\\Launcher.exe" -enableFullMode -uninstall=rdr2',
			),
		).toBe("rdr2");
		expect(titleId('"C:\\Other\\setup.exe" -uninstall=gta5')).toBeUndefined();
		expect(
			titleId('"C:\\R\\uninstall.exe" -uninstall=gta5 & calc'),
		).toBeUndefined();
		expect(titleId('"C:\\R\\Launcher.exe" /S')).toBeUndefined();
	});
});

describe("entries", () => {
	const apps = [
		toApp(
			"Rockstar Games Launcher",
			'"C:\\R\\Launcher\\uninstall.exe" -uninstall=launcher',
			'"C:\\R\\Launcher"',
		),
		toApp(
			"Red Dead Redemption 2",
			'"C:\\R\\Launcher\\Launcher.exe" -uninstall=rdr2',
			"D:\\Games\\RDR2",
		),
		toApp(
			"Grand Theft Auto V",
			'"C:\\R\\Launcher\\Launcher.exe" -uninstall=gta5',
			"D:\\Games\\Gone",
		),
		toApp(
			"Something new",
			'"C:\\R\\Launcher\\Launcher.exe" -uninstall=gta6',
			"D:\\Games\\GTA6",
		),
		toApp("Notepad++", "C:\\npp\\uninstall.exe"),
		toApp(),
	];

	test("an entry's values are trimmed, quotes stripped from its folder", () => {
		expect(apps[0]?.dir).toBe("C:\\R\\Launcher");
		expect(toApp("  Name ", " ", undefined)).toEqual({ name: "Name" });
	});

	test("known titles whose folder exists; not the launcher, not an unknown id", () => {
		const present = new Set(["D:\\Games\\RDR2", "D:\\Games\\GTA6"]);
		expect(toEntries(apps, (p) => present.has(p))).toEqual([
			{
				external_id: "rdr2",
				title: "Red Dead Redemption 2",
				launch: { kind: "rockstar", value: "rdr2" },
				detect: { install_dir: "D:\\Games\\RDR2" },
				platform: "PC",
			},
		]);
	});

	test("a title whose folder may not be read stays; one that is gone does not", () => {
		// A folder outside Program Files is denied inside the plugin's AppContainer. A parent
		// with no permissions denies the same way here.
		const root = fs.mkdtempSync(path.join(os.tmpdir(), "pf-rockstar-"));
		const locked = path.join(root, "locked");
		const game = path.join(locked, "RDR2");
		fs.mkdirSync(game, { recursive: true });
		fs.chmodSync(locked, 0o000);
		try {
			const titles = toEntries([
				toApp("RDR2", '"C:\\R\\Launcher.exe" -uninstall=rdr2', game),
				toApp(
					"GTA V",
					'"C:\\R\\Launcher.exe" -uninstall=gta5',
					path.join(root, "gone"),
				),
			]);
			expect(titles.map((t) => t.external_id)).toEqual(["rdr2"]);
		} finally {
			fs.chmodSync(locked, 0o700);
		}
	});
});

test("the launcher tile is on unless switched off", () => {
	expect(launcherEntries({ launcher: false })).toEqual([]);
	const [tile] = launcherEntries({});
	expect(tile?.role).toBe("launcher");
	expect(tile?.launch).toEqual({ kind: "launcher_ui", value: "rockstar" });
});
