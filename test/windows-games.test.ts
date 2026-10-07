// Which Game Bar exes become games, what they are called, and what the host is told to run.
// Everything else this plugin does is the kit's and is tested there.
import { describe, expect, test } from "bun:test";
import {
	type App,
	appFor,
	type Dump,
	externalId,
	GRANT_COMMAND,
	gameDir,
	gamesFrom,
	launcherOwned,
	packageSid,
	toEntry,
	validExe,
} from "../src/plugin.js";

/** The exes Game Bar listed on a real store-heavy box: every one belongs to a launcher. */
const STORE_BOX = [
	"C:\\Program Files (x86)\\Steam\\steamapps\\common\\Crimson Desert\\bin64\\CrimsonDesert.exe",
	"C:\\Program Files (x86)\\Steam\\steamapps\\common\\Cyberpunk 2077\\bin\\x64\\Cyberpunk2077.exe",
	"C:\\Program Files\\Epic Games\\Fortnite\\FortniteGame\\Binaries\\Win64\\FortniteClient-Win64-Shipping.exe",
	"C:\\Program Files (x86)\\Call of Duty Black Ops Cold War\\BlackOpsColdWar.exe",
	"C:\\Users\\Jürgen\\AppData\\Local\\Ubisoft\\r6siege\\RainbowSix.exe",
	"C:\\Users\\Jürgen\\AppData\\Roaming\\PrismLauncher\\java\\java-runtime-delta\\bin\\javaw.exe",
	"C:\\Riot Games\\VALORANT\\live\\ShooterGame\\Binaries\\Win64\\VALORANT-Win64-Shipping.exe",
];

/** Directory listings a launcher leaves behind, keyed by lower-cased path. */
const LISTINGS: Record<string, string[]> = {
	"c:\\program files (x86)\\call of duty black ops cold war": [
		".build.info",
		"BlackOpsColdWar.exe",
	],
	"d:\\gog\\celeste": ["goggame-1234.info", "Celeste.exe"],
	"d:\\epic\\alan wake 2": [".egstore", "AlanWake2.exe"],
	"d:\\games\\fc 26": ["__Installer", "FC26.exe"],
};
const list = (dir: string) => LISTINGS[dir.toLowerCase()] ?? [];
const GONE = new Set([STORE_BOX[6]!]);
const missing = (exe: string) => GONE.has(exe);

const app = (a: Partial<App>): App => ({
	name: undefined,
	publisher: undefined,
	dir: undefined,
	icon: undefined,
	...a,
});

describe("launcherOwned", () => {
	test("a launcher's library folder or install marker claims the exe", () => {
		for (const exe of STORE_BOX.slice(0, 5)) {
			expect(launcherOwned(exe, list)).toBe(true);
		}
		expect(launcherOwned("D:\\GOG\\Celeste\\Celeste.exe", list)).toBe(true);
		// The marker sits in the install root, several folders above the exe.
		expect(
			launcherOwned("D:\\Epic\\Alan Wake 2\\bin\\x64\\AlanWake2.exe", list),
		).toBe(true);
		expect(launcherOwned("D:\\Games\\FC 26\\FC26.exe", list)).toBe(true);
		expect(
			launcherOwned(
				"C:\\Program Files\\Rockstar Games\\Red Dead Redemption 2\\RDR2.exe",
				list,
			),
		).toBe(true);
	});

	test("a standalone install is nobody's, and the drive root is never listed", () => {
		const listed: string[] = [];
		const spy = (dir: string) => {
			listed.push(dir);
			return dir.length <= 3 ? [".egstore"] : [];
		};
		expect(
			launcherOwned("D:\\Games\\Hollow Knight\\hollow_knight.exe", spy),
		).toBe(false);
		expect(listed).toEqual(["D:\\Games\\Hollow Knight", "D:\\Games"]);
	});

	test("a marker in a folder that may not be listed still claims the exe", () => {
		// Battle.net locks its game folders; inside the AppContainer a listing is denied, while a
		// stat of the marker's name says it is there.
		const denied = () => [];
		const exists = (p: string) =>
			p === "C:\\Program Files (x86)\\Cold War\\.build.info";
		expect(
			launcherOwned(
				"C:\\Program Files (x86)\\Cold War\\BlackOpsColdWar.exe",
				denied,
				exists,
			),
		).toBe(true);
		expect(
			launcherOwned(
				"D:\\Games\\Hollow Knight\\hollow_knight.exe",
				denied,
				exists,
			),
		).toBe(false);
	});
});

describe("gamesFrom", () => {
	test("a box where every game is a launcher's lists nothing", () => {
		expect(
			gamesFrom({ exes: STORE_BOX, denied: [], apps: [] }, list, missing),
		).toEqual([]);
	});

	test("standalone games are titled from Uninstall, else their folder", () => {
		const dump: Dump = {
			exes: [
				...STORE_BOX,
				"D:\\Games\\Hollow Knight\\hollow_knight.exe",
				"d:\\games\\hollow knight\\HOLLOW_KNIGHT.EXE",
				"C:\\Program Files\\Foo Studio\\Bar Game\\bin\\x64\\bar.exe",
				"relative\\game.exe",
			],
			denied: [],
			apps: [
				app({ name: "Games", dir: "D:\\Games" }),
				app({
					name: "Hollow Knight",
					publisher: "Team Cherry",
					dir: "D:\\Games\\Hollow Knight\\",
				}),
			],
		};
		const games = gamesFrom(dump, list, missing);
		expect(games.map((g) => [g.title, g.publisher ?? null])).toEqual([
			["Hollow Knight", "Team Cherry"],
			["Bar Game", null],
		]);
	});
});

describe("appFor", () => {
	const exe = "C:\\Program Files\\Studio\\Game\\game.exe";

	test("the deepest install location wins over a parent one", () => {
		const apps = [
			app({ name: "Studio Bundle", dir: "C:\\Program Files\\Studio" }),
			app({ name: "Game", dir: "C:\\Program Files\\Studio\\Game" }),
		];
		expect(appFor(exe, apps)?.name).toBe("Game");
	});

	test("an entry whose icon is the exe matches when no location does", () => {
		const apps = [app({ name: "Game", icon: `"${exe}",0` })];
		expect(appFor(exe, apps)?.name).toBe("Game");
	});

	test("a drive root or a nameless entry is never the match", () => {
		const apps = [
			app({ name: "Everything", dir: "C:\\" }),
			app({ dir: "C:\\Program Files\\Studio\\Game" }),
		];
		expect(appFor(exe, apps)).toBeUndefined();
	});
});

describe("toEntry", () => {
	test("the host is handed the exe and nothing else", () => {
		const exe = "D:\\Games\\Hollow Knight\\hollow_knight.exe";
		const entry = toEntry(exe, undefined);
		expect(entry.launch).toEqual({ kind: "gamebar", value: exe });
		expect(entry.detect).toEqual({ exe });
		expect(entry.title).toBe("Hollow Knight");
		expect(entry.external_id).toMatch(/^[0-9a-f]{16}$/);
		expect(externalId(exe.toUpperCase())).toBe(entry.external_id);
	});

	test("build-output folders are climbed for the title", () => {
		expect(
			gameDir("C:\\Games\\Cyberpunk 2077\\bin\\x64\\Cyberpunk2077.exe"),
		).toBe("C:\\Games\\Cyberpunk 2077");
		expect(
			gameDir(
				"D:\\Fortnite\\FortniteGame\\Binaries\\Win64\\FortniteClient-Win64-Shipping.exe",
			),
		).toBe("D:\\Fortnite");
		expect(gameDir("D:\\Binaries\\Win64\\x.exe")).toBe("D:\\");
		expect(toEntry("C:\\game.exe", undefined).title).toBe("game");
	});
});

test("validExe matches the host's check", () => {
	expect(validExe("C:\\Games\\Jürgen's Game\\game.exe")).toBe(true);
	expect(validExe("\\\\server\\share\\game.exe")).toBe(false);
	expect(validExe('C:\\Games\\x.exe" --flag')).toBe(false);
	expect(validExe("C:\\Games\\x.bat")).toBe(false);
	expect(validExe("C:\\Games\\a\nb.exe")).toBe(false);
});

describe("the grant a user runs", () => {
	test("names the AppContainer SID Windows derives from the plugin's id", () => {
		// Read off a real box: the ACE converge placed for battlenet's package.
		expect(packageSid("battlenet")).toBe(
			"S-1-15-2-1859614994-2626986764-1213587770-3023529736-1874735235-1711020470-433443758",
		);
	});

	test("admits the runner's account and this plugin's package", () => {
		expect(GRANT_COMMAND).toContain("'S-1-5-19'");
		expect(GRANT_COMMAND).toContain(`'${packageSid("windows-games")}'`);
	});
});
