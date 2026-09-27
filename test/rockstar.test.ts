import { describe, expect, test } from "bun:test";
import { parseApps, titleId, toEntries } from "../src/plugin.js";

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
	const apps = parseApps(
		JSON.stringify([
			{
				name: "Rockstar Games Launcher",
				uninstall: '"C:\\R\\Launcher\\uninstall.exe" -uninstall=launcher',
				dir: '"C:\\R\\Launcher"',
			},
			{
				name: "Red Dead Redemption 2",
				uninstall: '"C:\\R\\Launcher\\Launcher.exe" -uninstall=rdr2',
				dir: "D:\\Games\\RDR2",
			},
			{
				name: "Grand Theft Auto V",
				uninstall: '"C:\\R\\Launcher\\Launcher.exe" -uninstall=gta5',
				dir: "D:\\Games\\Gone",
			},
			{
				name: "Something new",
				uninstall: '"C:\\R\\Launcher\\Launcher.exe" -uninstall=gta6',
				dir: "D:\\Games\\GTA6",
			},
			{ name: "Notepad++", uninstall: "C:\\npp\\uninstall.exe" },
			null,
		]),
	);

	test("the launcher's JSON reads, quotes stripped from folders", () => {
		expect(apps?.[0]?.dir).toBe("C:\\R\\Launcher");
		expect(parseApps("not json")).toBeUndefined();
		expect(parseApps("{}")).toBeUndefined();
	});

	test("known titles whose folder exists; not the launcher, not an unknown id", () => {
		const present = new Set(["D:\\Games\\RDR2", "D:\\Games\\GTA6"]);
		expect(toEntries(apps ?? [], (p) => present.has(p))).toEqual([
			{
				external_id: "rdr2",
				title: "Red Dead Redemption 2",
				launch: { kind: "rockstar", value: "rdr2" },
				detect: { install_dir: "D:\\Games\\RDR2" },
				platform: "PC",
			},
		]);
	});
});
