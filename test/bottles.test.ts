// The Bottles-specific half. Everything else this plugin does (claiming the store, reconciling,
// serving __config and /__launch, the CLI verbs) is the kit's and is tested there.
import { describe, expect, test } from "bun:test";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import {
	bottleRoots,
	launcherEntries,
	scanRoot,
	toEntry,
	usesFlatpak,
	wantedDirs,
} from "../src/plugin.js";

const HADES = "0f3e1e2a-1111-4c2b-9b1e-000000000001";
const ROCK = "0f3e1e2a-1111-4c2b-9b1e-000000000002";
const GONE = "0f3e1e2a-1111-4c2b-9b1e-000000000003";

/**
 * A bottles root shaped like Bottles writes it — PyYAML output, uuid-keyed programs — with two
 * bottles: `Games` (two live programs, one removed) and `Empty` (none), plus a stray file.
 */
const makeRoot = (): { root: string; games: string } => {
	const root = fs.mkdtempSync(path.join(os.tmpdir(), "pf-bottles-"));
	const games = path.join(root, "Games");
	const hadesDir = path.join(games, "drive_c/Program Files/Hades");
	const rockDir = path.join(games, "drive_c/Program Files/Rock 'n' Roll");
	fs.mkdirSync(hadesDir, { recursive: true });
	fs.mkdirSync(rockDir, { recursive: true });
	fs.writeFileSync(path.join(hadesDir, "Hades.exe"), "MZ");
	fs.writeFileSync(
		path.join(games, "bottle.yml"),
		`Arch: win64
Creation_Date: '2025-01-01 12:00:00.000000'
Environment: Gaming
External_Programs:
  ${HADES}:
    arguments: ''
    dxvk: null
    executable: Hades.exe
    folder: C:\\Program Files\\Hades
    id: ${HADES}
    name: Hades
    path: C:\\Program Files\\Hades\\Hades.exe
    removed: null
  ${ROCK}:
    executable: Game.exe
    folder: ${rockDir}
    id: ${ROCK}
    name: Rock 'n' Roll
    path: ${rockDir}/Game.exe
  ${GONE}:
    id: ${GONE}
    name: Gone
    path: C:\\gone.exe
    removed: true
Name: Games
Path: Games
`,
	);
	fs.mkdirSync(path.join(root, "Empty"));
	fs.writeFileSync(
		path.join(root, "Empty/bottle.yml"),
		"External_Programs: {}\nName: Empty\nPath: Empty\n",
	);
	fs.writeFileSync(path.join(root, "stray.txt"), "not a bottle");
	return { root, games };
};

describe("scanning a bottles root", () => {
	test("lists live programs, skips removed ones, ignores empty bottles", () => {
		const { root, games } = makeRoot();
		const programs = scanRoot(root);
		expect(programs.map((p) => p.name)).toEqual(["Hades", "Rock 'n' Roll"]);
		const hades = programs[0]!;
		expect(hades).toMatchObject({
			bottleDir: games,
			id: HADES,
			bottle: "Games",
		});
		// A `C:\` path maps into the prefix; the Windows-style `folder` does not, so the exe's
		// directory stands in for it.
		expect(hades.exe).toBe(
			path.join(games, "drive_c/Program Files/Hades/Hades.exe"),
		);
		expect(hades.installDir).toBe(
			path.join(games, "drive_c/Program Files/Hades"),
		);
		// A Unix `folder` that exists is used as-is; a missing exe yields no `exe` hint.
		const rock = programs[1]!;
		expect(rock.installDir).toBe(
			path.join(games, "drive_c/Program Files/Rock 'n' Roll"),
		);
		expect(rock.exe).toBeUndefined();
	});

	test("maps programs to entries the host can launch through us", () => {
		const { root, games } = makeRoot();
		const [hades, rock] = scanRoot(root).map((p) => toEntry(p));
		expect(hades).toEqual({
			external_id: `Games/${HADES}`,
			title: "Hades",
			launch: {
				kind: "exec",
				// Which template depends on whether this box has a native bottles-cli.
				value: usesFlatpak(games) ? "flatpak" : "native",
				args: [
					{ name: "bottle", value: "Games" },
					{ name: "program", value: "Hades" },
				],
			},
			detect: {
				install_dir: path.join(games, "drive_c/Program Files/Hades"),
				exe: path.join(games, "drive_c/Program Files/Hades/Hades.exe"),
			},
			platform: "PC",
		});
		expect(rock?.detect).toEqual({
			install_dir: path.join(games, "drive_c/Program Files/Rock 'n' Roll"),
		});
	});

	test("a missing root or a broken bottle.yml is an empty list", () => {
		expect(scanRoot("/nonexistent/pf-bottles")).toEqual([]);
		const root = fs.mkdtempSync(path.join(os.tmpdir(), "pf-bottles-"));
		fs.mkdirSync(path.join(root, "Bad"));
		fs.writeFileSync(path.join(root, "Bad/bottle.yml"), "Name: [unclosed");
		expect(scanRoot(root)).toEqual([]);
	});

	test("folder requests cover the root, its library metadata, and program dirs", () => {
		const { root, games } = makeRoot();
		const dirs = wantedDirs({ bottlesDir: root });
		expect(dirs).toContain(root);
		expect(dirs).toContain(path.dirname(root));
		expect(dirs).toContain(path.join(games, "drive_c/Program Files/Hades"));
		expect(dirs).toContain(
			path.join(games, "drive_c/Program Files/Rock 'n' Roll"),
		);
	});

	test("folder requests keep a program dir the sandbox cannot stat", () => {
		const root = fs.mkdtempSync(path.join(os.tmpdir(), "pf-bottles-"));
		const bottle = path.join(root, "Games");
		const locked = path.join(root, "locked");
		fs.mkdirSync(bottle, { recursive: true });
		fs.writeFileSync(
			path.join(bottle, "bottle.yml"),
			`External_Programs:\n  game:\n    name: Locked\n    path: ${locked}/Game.exe\nName: Games\n`,
		);
		expect(scanRoot(root)[0]?.installDir).toBeUndefined();
		expect(wantedDirs({ bottlesDir: root })).toContain(locked);
	});
});

describe("launching", () => {
	test("publishes the bottle and program names, not a command line", () => {
		const { root } = makeRoot();
		const [hades, rock] = scanRoot(root);
		expect(toEntry(hades!).launch).toEqual({
			kind: "exec",
			value: usesFlatpak(root) ? "flatpak" : "native",
			args: [
				{ name: "bottle", value: "Games" },
				{ name: "program", value: "Hades" },
			],
		});
		// A quote in a program name is just a value here; the host quotes it into one argv element.
		expect(toEntry(rock!).launch?.args).toEqual([
			{ name: "bottle", value: "Games" },
			{ name: "program", value: "Rock 'n' Roll" },
		]);
	});

	test("a bottle under the Flatpak data dir takes the flatpak template", () => {
		expect(
			usesFlatpak("/home/u/.var/app/com.usebottles.bottles/data/bottles/Games"),
		).toBe(true);
	});
});

describe("bottle roots", () => {
	test("one folder under two spellings scans once, as on Fedora Atomic", () => {
		const base = fs.realpathSync(
			fs.mkdtempSync(path.join(os.tmpdir(), "pf-linkhome-")),
		);
		const real = path.join(base, "var/home/u/.local/share/bottles/bottles");
		fs.mkdirSync(real, { recursive: true });
		fs.symlinkSync(path.join(base, "var/home"), path.join(base, "home"));
		// The override under `/var/home`, `$XDG_DATA_HOME` under the `/home` link.
		const saved = process.env.XDG_DATA_HOME;
		process.env.XDG_DATA_HOME = path.join(base, "home/u/.local/share");
		try {
			expect(bottleRoots({ bottlesDir: real })).toEqual([real]);
		} finally {
			if (saved === undefined) delete process.env.XDG_DATA_HOME;
			else process.env.XDG_DATA_HOME = saved;
			fs.rmSync(base, { recursive: true, force: true });
		}
	});
});

test("the launcher tile is on unless switched off", () => {
	expect(launcherEntries({ launcher: false })).toEqual([]);
	const [tile] = launcherEntries({});
	expect(tile?.role).toBe("launcher");
	expect(tile?.launch).toEqual({ kind: "launcher_ui", value: "bottles" });
});
