// The Ubisoft-specific half. Everything else this plugin does (claiming the store, reconciling,
// serving __config, the CLI verbs) is the kit's and is tested there. The registry reads themselves
// need Windows; what is pinned here is the parse of real `reg.exe` output into entries.
import { describe, expect, test } from "bun:test";
import { parseRegQuery, parseRegSubKeys } from "@punktfunk/plugin-kit/library";
import {
	normalizeInstallDir,
	titleFor,
	toEntry,
	validGameId,
} from "../src/plugin.js";

const INSTALLS = "HKLM\\SOFTWARE\\WOW6432Node\\Ubisoft\\Launcher\\Installs";
const INSTALLS_FULL =
	"HKEY_LOCAL_MACHINE\\SOFTWARE\\WOW6432Node\\Ubisoft\\Launcher\\Installs";
const UNINSTALL_FULL =
	"HKEY_LOCAL_MACHINE\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall";

/** `reg.exe query <key>` output: a blank line, the key header, indented value rows. */
const regOut = (key: string, rows: ReadonlyArray<[string, string, string]>) =>
	[
		"",
		key,
		...rows.map(([name, type, data]) => `    ${name}    ${type}    ${data}`),
		"",
	].join("\r\n");

describe("InstallDir normalization", () => {
	test("turns Ubisoft's forward slashes into a trailing-free Windows path", () => {
		expect(normalizeInstallDir("D:/Games/Far Cry 6/")).toBe(
			"D:\\Games\\Far Cry 6",
		);
		expect(normalizeInstallDir("C:/Program Files (x86)/Ubisoft/game")).toBe(
			"C:\\Program Files (x86)\\Ubisoft\\game",
		);
		expect(normalizeInstallDir("  D:\\Games\\AC\\  ")).toBe("D:\\Games\\AC");
	});

	test("keeps a drive root's separator and refuses an empty value", () => {
		expect(normalizeInstallDir("D:/")).toBe("D:\\");
		expect(normalizeInstallDir("")).toBeUndefined();
		expect(normalizeInstallDir("   ")).toBeUndefined();
	});
});

describe("game id validation", () => {
	test("accepts digits only, like the host's uplay launch check", () => {
		expect(validGameId("5595")).toBe(true);
		expect(validGameId("")).toBe(false);
		expect(validGameId("5595/0")).toBe(false);
		expect(validGameId("Installs")).toBe(false);
	});
});

describe("title fallback", () => {
	test("prefers DisplayName, then the leaf folder, then the id", () => {
		expect(titleFor("5595", "D:\\Games\\Far Cry 6", "Far Cry 6")).toBe(
			"Far Cry 6",
		);
		expect(titleFor("5595", "D:\\Games\\Far Cry 6", "  ")).toBe("Far Cry 6");
		expect(titleFor("5595", "D:\\Games\\Far Cry 6")).toBe("Far Cry 6");
		expect(titleFor("5595", "D:\\")).toBe("5595");
	});
});

describe("registry values to entries", () => {
	const ids = parseRegSubKeys(
		["", `${INSTALLS_FULL}\\5595`, `${INSTALLS_FULL}\\abc`, ""].join("\r\n"),
		INSTALLS,
	);

	test("maps a real reg.exe dump to a uplay entry with an install-dir hint", () => {
		expect(ids).toEqual(["5595", "abc"]);
		const install = parseRegQuery(
			regOut(`${INSTALLS_FULL}\\5595`, [
				["InstallDir", "REG_SZ", "D:/Games/Far Cry 6/"],
				["Language", "REG_SZ", "en-US"],
			]),
		);
		const uninstall = parseRegQuery(
			regOut(`${UNINSTALL_FULL}\\Uplay Install 5595`, [
				["DisplayName", "REG_SZ", "Far Cry 6"],
				["DisplayIcon", "REG_SZ", "D:/Games/Far Cry 6/FarCry6.exe"],
			]),
		);
		expect(toEntry("5595", install, uninstall)).toEqual({
			external_id: "5595",
			title: "Far Cry 6",
			launch: { kind: "uplay", value: "5595" },
			detect: { install_dir: "D:\\Games\\Far Cry 6" },
			platform: "PC",
		});
	});

	test("falls back to the folder name when there is no uninstall entry", () => {
		const install = parseRegQuery(
			regOut(`${INSTALLS_FULL}\\5595`, [
				["InstallDir", "REG_SZ", "D:/Games/Far Cry 6/"],
			]),
		);
		expect(toEntry("5595", install, [])?.title).toBe("Far Cry 6");
	});

	test("refuses a non-numeric id or a missing InstallDir", () => {
		const install = parseRegQuery(
			regOut(`${INSTALLS_FULL}\\abc`, [
				["InstallDir", "REG_SZ", "D:/Games/Whatever/"],
			]),
		);
		expect(toEntry("abc", install, [])).toBeUndefined();
		expect(
			toEntry("5595", parseRegQuery(regOut(`${INSTALLS_FULL}\\5595`, [])), []),
		).toBeUndefined();
		expect(toEntry("5595", [], [])).toBeUndefined();
	});
});
