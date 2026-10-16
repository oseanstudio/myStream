// The Ubisoft-specific half. Everything else this plugin does (claiming the store, reconciling,
// serving __config, the CLI verbs) is the kit's and is tested there. The registry reads themselves
// need Windows; what is pinned here is the parse of real `reg.exe` output into entries.
import { describe, expect, test } from "bun:test";
import { parseRegQuery, parseRegSubKeys } from "@punktfunk/plugin-kit/library";
import {
	dedupeById,
	launcherEntries,
	normalizeInstallDir,
	titleFor,
	toEntry,
	type UbisoftEntry,
	userSid,
	validGameId,
} from "../src/plugin.js";

const INSTALLS = "HKLM\\SOFTWARE\\WOW6432Node\\Ubisoft\\Launcher\\Installs";
const INSTALLS_FULL =
	"HKEY_LOCAL_MACHINE\\SOFTWARE\\WOW6432Node\\Ubisoft\\Launcher\\Installs";
const USER_INSTALLS =
	"HKEY_CURRENT_USER\\SOFTWARE\\Ubisoft\\Launcher\\Installs";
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

/** One install record as `reg.exe` prints it under `root`. */
const install = (root: string, id: string, dir: string) =>
	parseRegQuery(regOut(`${root}\\${id}`, [["InstallDir", "REG_SZ", dir]]));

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
		const values = parseRegQuery(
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
		expect(toEntry("5595", values, uninstall)).toEqual({
			external_id: "5595",
			title: "Far Cry 6",
			launch: { kind: "uplay", value: "5595" },
			detect: { install_dir: "D:\\Games\\Far Cry 6" },
			platform: "PC",
		});
	});

	test("falls back to the folder name when there is no uninstall entry", () => {
		expect(
			toEntry("5595", install(INSTALLS_FULL, "5595", "D:/Games/Far Cry 6/"), [])
				?.title,
		).toBe("Far Cry 6");
	});

	test("refuses a non-numeric id, a missing InstallDir, or a bare InstallState", () => {
		expect(
			toEntry("abc", install(INSTALLS_FULL, "abc", "D:/Games/Whatever/"), []),
		).toBeUndefined();
		expect(
			toEntry("5595", parseRegQuery(regOut(`${INSTALLS_FULL}\\5595`, [])), []),
		).toBeUndefined();
		// The residual a current client leaves behind: the .173 box's id 1843.
		expect(
			toEntry(
				"1843",
				parseRegQuery(
					regOut(`${USER_INSTALLS}\\1843`, [
						["InstallState", "REG_DWORD", "0x1"],
					]),
				),
				[],
			),
		).toBeUndefined();
	});
});

describe("user hives", () => {
	test("keeps only signed-in users' SIDs from a real HKEY_USERS listing", () => {
		const stdout = [
			"",
			"HKEY_USERS\\.DEFAULT",
			"HKEY_USERS\\S-1-5-18",
			"HKEY_USERS\\S-1-5-19",
			"HKEY_USERS\\S-1-5-20",
			"HKEY_USERS\\S-1-5-21-1234567890-987654321-1122334455-1001",
			"HKEY_USERS\\S-1-5-21-1234567890-987654321-1122334455-1001_Classes",
			"",
		].join("\r\n");
		expect(parseRegSubKeys(stdout, "HKEY_USERS").filter(userSid)).toEqual([
			"S-1-5-21-1234567890-987654321-1122334455-1001",
		]);
		expect(userSid("S-1-5-21")).toBe(false);
		// An Entra ID account signs in with an `S-1-12-1-…` SID.
		expect(userSid("S-1-12-1-111-222-333-444")).toBe(true);
	});

	test("the first hive to list an id wins, in walk order", () => {
		const machine = toEntry(
			"5595",
			install(INSTALLS_FULL, "5595", "C:/Games/Far Cry 6/"),
			[],
		) as UbisoftEntry;
		const user = toEntry(
			"5595",
			install(USER_INSTALLS, "5595", "D:/Games/Far Cry 6/"),
			[],
		) as UbisoftEntry;
		const other = toEntry(
			"1843",
			install(USER_INSTALLS, "1843", "D:/Games/AC/"),
			[],
		) as UbisoftEntry;
		expect(
			dedupeById([machine, user, other]).map((e) => e.detect.install_dir),
		).toEqual(["C:\\Games\\Far Cry 6", "D:\\Games\\AC"]);
		expect(dedupeById([])).toEqual([]);
	});
});

test("the launcher tile is on unless switched off", () => {
	expect(launcherEntries({ launcher: false })).toEqual([]);
	const [tile] = launcherEntries({});
	expect(tile?.role).toBe("launcher");
	expect(tile?.launch).toEqual({ kind: "launcher_ui", value: "ubisoft" });
});
