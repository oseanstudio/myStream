// The Bottles-specific half. Everything else this plugin does (claiming the store, reconciling,
// serving __config and /__launch, the CLI verbs) is the kit's and is tested there.
import { describe, expect, test } from "bun:test";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import {
	launchCommand,
	resolveLaunch,
	scanRoot,
	toEntry,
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
			launch: { kind: "plugin", value: `${games}/${HADES}` },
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
});

describe("launching", () => {
	test("quotes bottle and program names for the shell, native and Flatpak", () => {
		const { root } = makeRoot();
		const [hades, rock] = scanRoot(root);
		expect(launchCommand(hades!, false)).toBe(
			"bottles-cli run -b 'Games' -p 'Hades'",
		);
		expect(launchCommand(rock!, false)).toBe(
			"bottles-cli run -b 'Games' -p 'Rock '\\''n'\\'' Roll'",
		);
		expect(launchCommand(hades!, true)).toBe(
			"flatpak run --command=bottles-cli com.usebottles.bottles run -b 'Games' -p 'Hades'",
		);
	});

	test("resolves a published key and disowns everything else", () => {
		const { root, games } = makeRoot();
		expect(resolveLaunch([root], `${games}/${HADES}`)?.command).toEndWith(
			"run -b 'Games' -p 'Hades'",
		);
		// A removed program was never published, so its key is as foreign as a made-up one.
		expect(resolveLaunch([root], `${games}/${GONE}`)).toBeNull();
		expect(resolveLaunch([root], "nope")).toBeNull();
		expect(resolveLaunch([], `${games}/${HADES}`)).toBeNull();
	});
});
