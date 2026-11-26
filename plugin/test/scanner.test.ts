import { describe, expect, test } from "bun:test";
import {
	type DirEnt,
	makeExcluder,
	type ScanFs,
	scanRoot,
} from "../src/domain/scanner.js";
import { platform } from "./registry.js";

/** A synthetic filesystem from a flat `{ absPath: contents }` map (dirs inferred). */
const synthFs = (files: Record<string, string>): ScanFs => {
	const norm = (p: string) => p.replace(/\/+$/, "");
	return {
		readDir(dir): DirEnt[] {
			const base = norm(dir);
			const children = new Map<string, boolean>(); // name → isDir
			for (const f of Object.keys(files)) {
				if (!f.startsWith(`${base}/`)) continue;
				const rest = f.slice(base.length + 1);
				const slash = rest.indexOf("/");
				if (slash === -1) children.set(rest, false);
				else children.set(rest.slice(0, slash), true);
			}
			return [...children].map(([name, isDir]) => ({
				name,
				isDir,
				isFile: !isDir,
			}));
		},
		readText(file) {
			const c = files[norm(file)];
			if (c === undefined) throw new Error(`no such file: ${file}`);
			return c;
		},
	};
};

const snes = platform("snes");
const ps1 = platform("psx");

const rels = (
	root: string,
	files: Record<string, string>,
	platform = snes,
	excludes?: string[],
) =>
	scanRoot(synthFs(files), root, platform, excludes)
		.map((c) => c.relPath)
		.sort();

describe("scanRoot — cartridge platform", () => {
	test("matches platform extensions, recurses, ignores others", () => {
		const got = rels("/roms/snes", {
			"/roms/snes/Chrono Trigger (USA).sfc": "",
			"/roms/snes/Super Metroid.smc": "",
			"/roms/snes/readme.txt": "",
			"/roms/snes/sub/Zelda.sfc": "",
		});
		expect(got).toEqual([
			"Chrono Trigger (USA).sfc",
			"Super Metroid.smc",
			"sub/Zelda.sfc",
		]);
	});

	test("accepts archives regardless of extension list", () => {
		const got = rels("/roms/snes", {
			"/roms/snes/Game.zip": "",
			"/roms/snes/x.foo": "",
		});
		expect(got).toEqual(["Game.zip"]);
	});

	test("excludes apply (glob + directory)", () => {
		const got = rels(
			"/roms/snes",
			{
				"/roms/snes/A.sfc": "",
				"/roms/snes/A.sav": "",
				"/roms/snes/bios/x.sfc": "",
			},
			snes,
			["*.sav", "bios/**"],
		);
		expect(got).toEqual(["A.sfc"]);
	});
});

describe("scanRoot — disc folding", () => {
	test("m3u playlist folds its cues and their bins into one entry", () => {
		const got = rels(
			"/roms/ps1",
			{
				"/roms/ps1/FF7.m3u": "FF7 (Disc 1).cue\nFF7 (Disc 2).cue\n",
				"/roms/ps1/FF7 (Disc 1).cue":
					'FILE "FF7 (Disc 1).bin" BINARY\n  TRACK 01 MODE2/2352',
				"/roms/ps1/FF7 (Disc 1).bin": "",
				"/roms/ps1/FF7 (Disc 2).cue": 'FILE "FF7 (Disc 2).bin" BINARY',
				"/roms/ps1/FF7 (Disc 2).bin": "",
			},
			ps1,
		);
		expect(got).toEqual(["FF7.m3u"]);
	});

	test("a standalone cue hides its bin", () => {
		const got = rels(
			"/roms/ps1",
			{
				"/roms/ps1/Tekken.cue": 'FILE "Tekken.bin" BINARY',
				"/roms/ps1/Tekken.bin": "",
			},
			ps1,
		);
		expect(got).toEqual(["Tekken.cue"]);
	});

	test("chd stands alone", () => {
		const got = rels("/roms/ps1", { "/roms/ps1/Crash.chd": "" }, ps1);
		expect(got).toEqual(["Crash.chd"]);
	});
});

describe("makeExcluder", () => {
	test("bare pattern matches at any depth; negation re-includes", () => {
		const ex = makeExcluder(["*.sav", "!keep/**"]);
		expect(ex("a/b/x.sav")).toBe(true);
		expect(ex("keep/x.sav")).toBe(false);
		expect(ex("a/b/x.sfc")).toBe(false);
	});
});

// ---------------------------------------------------------------- folder-shaped platforms

const ps3 = platform("ps3");
const wiiu = platform("wiiu");
const scummvm = platform("scummvm");

/** The whole candidate, not just its relPath — folder shapes are about WHICH path launches. */
const scan = (
	root: string,
	files: Record<string, string>,
	platform: Parameters<typeof scanRoot>[2],
	excludes?: string[],
) => scanRoot(synthFs(files), root, platform, excludes);

describe("scanRoot — folder-shaped platforms", () => {
	test("a PS3 disc rip is ONE entry, named by its folder, launching its EBOOT", () => {
		const got = scan(
			"/roms/ps3",
			{
				"/roms/ps3/Demon's Souls [BLES00932]/PS3_GAME/USRDIR/EBOOT.BIN": "",
				"/roms/ps3/Demon's Souls [BLES00932]/PS3_GAME/ICON0.PNG": "",
				"/roms/ps3/Demon's Souls [BLES00932]/PS3_GAME/USRDIR/data.psarc": "",
				"/roms/ps3/Demon's Souls [BLES00932]/PS3_DISC.SFB": "",
			},
			ps3,
		);
		expect(got).toHaveLength(1);
		const entry = got[0];
		// Identity AND title come from the folder: every PS3 game's EBOOT path is identical.
		expect(entry?.relPath).toBe("Demon's Souls [BLES00932]");
		expect(entry?.stem).toBe("Demon's Souls [BLES00932]");
		expect(entry?.isFolder).toBe(true);
		expect(entry?.absPath).toBe(
			"/roms/ps3/Demon's Souls [BLES00932]/PS3_GAME/USRDIR/EBOOT.BIN",
		);
		expect(entry?.gameDir).toBe("/roms/ps3/Demon's Souls [BLES00932]");
	});

	test("an HDD-shaped PS3 title (USRDIR at its own root) also matches", () => {
		const got = scan(
			"/roms/ps3",
			{ "/roms/ps3/BLUS30443/USRDIR/EBOOT.BIN": "" },
			ps3,
		);
		expect(got.map((c) => c.relPath)).toEqual(["BLUS30443"]);
	});

	test("a PS3 disc image boots as itself; an installer beside it is no game", () => {
		const got = scan(
			"/roms/ps3",
			{
				"/roms/ps3/ModNation Racers/ModNation Racers (Europe).iso": "",
				"/roms/ps3/ModNation Racers/README.TXT": "",
				"/roms/ps3/God of War II HD/EP9000-NPEA00256.rap": "",
				"/roms/ps3/God of War II HD/PLt5gI0T1k3.pkg": "",
				"/roms/ps3/Demon's Souls/PS3_GAME/USRDIR/EBOOT.BIN": "",
			},
			ps3,
		);
		expect(got.map((c) => c.relPath).sort()).toEqual([
			"Demon's Souls",
			"ModNation Racers/ModNation Racers (Europe).iso",
		]);
	});

	test("nothing inside a claimed game folder becomes its own entry", () => {
		// The point of pruning: one PS3 game is thousands of files, and a nested EBOOT would
		// otherwise be published as a second, unlaunchable copy of the same game.
		const got = scan(
			"/roms/ps3",
			{
				"/roms/ps3/Game A/PS3_GAME/USRDIR/EBOOT.BIN": "",
				"/roms/ps3/Game A/PS3_GAME/USRDIR/sub/EBOOT.BIN": "",
				"/roms/ps3/Game B/USRDIR/EBOOT.BIN": "",
			},
			ps3,
		);
		expect(got.map((c) => c.relPath).sort()).toEqual(["Game A", "Game B"]);
	});

	test("Wii U mixes unpacked folders and single-file dumps without double-counting", () => {
		const got = scan(
			"/roms/wiiu",
			{
				"/roms/wiiu/Splatoon [ALCP01]/code/alcp.rpx": "",
				"/roms/wiiu/Splatoon [ALCP01]/content/data.bin": "",
				"/roms/wiiu/Super Mario 3D World.wua": "",
			},
			wiiu,
		);
		expect(got.map((c) => c.relPath).sort()).toEqual([
			"Splatoon [ALCP01]",
			"Super Mario 3D World.wua",
		]);
		expect(got.find((c) => c.isFolder)?.absPath).toBe(
			"/roms/wiiu/Splatoon [ALCP01]/code/alcp.rpx",
		);
	});

	test("a Wii U update or DLC folder is no game, and its files stay hidden", () => {
		const appXml = (id: string) =>
			`<app><title_id type="hexBinary" length="8">${id}</title_id></app>`;
		const got = scan(
			"/roms/wiiu",
			{
				"/roms/wiiu/Base/DKC [ARKP01]/code/rs10.rpx": "",
				"/roms/wiiu/Base/DKC [ARKP01]/code/app.xml": appXml("0005000010138300"),
				"/roms/wiiu/Upd/DKC (UPDATE DATA) (v17)/code/rs10.rpx": "",
				"/roms/wiiu/Upd/DKC (UPDATE DATA) (v17)/code/app.xml":
					appXml("0005000E10138300"),
				"/roms/wiiu/Upd/MK8 (DLC)/code/aoc.rpx": "",
				"/roms/wiiu/Upd/MK8 (DLC)/code/app.xml": appXml("0005000C1010ED00"),
			},
			wiiu,
		);
		expect(got.map((c) => c.relPath)).toEqual(["Base/DKC [ARKP01]"]);
	});

	test("a Switch dump named with its title id names the game, not its folder", () => {
		const switchP = platform("switch");
		const got = scan(
			"/roms/switch",
			{
				"/roms/switch/Zelda SSHD/base/The Legend of Zelda Skyward Sword HD [01002DA013484000][v0].nsp":
					"",
				"/roms/switch/Smash/base/Smash Ultimate (01006A800016E000)(v0).nsp": "",
			},
			switchP,
		);
		expect(got.map((c) => [c.relPath, c.stem]).sort()).toEqual([
			["Smash", "Smash"],
			[
				"Zelda SSHD",
				"The Legend of Zelda Skyward Sword HD [01002DA013484000][v0]",
			],
		]);
	});

	test('markers ["*"] with minDepth 1 makes every subdirectory a game — never the root', () => {
		const got = scan(
			"/roms/scummvm",
			{
				"/roms/scummvm/index.txt": "", // a loose file AT the root
				"/roms/scummvm/Monkey Island/monkey.000": "",
				"/roms/scummvm/Day of the Tentacle/tentacle.000": "",
			},
			scummvm,
		);
		// Without minDepth the root matches its own `index.txt` and swallows the whole library.
		expect(got.map((c) => c.relPath).sort()).toEqual([
			"Day of the Tentacle",
			"Monkey Island",
		]);
		// `launch: "folder"` hands the directory itself to ScummVM, not a file inside it.
		expect(got[0]?.absPath).toBe(got[0]?.gameDir);
		expect(got[0]?.ext).toBe("");
	});

	test("excludes prune folder candidates too", () => {
		const got = scan(
			"/roms/ps3",
			{
				"/roms/ps3/Keep/PS3_GAME/USRDIR/EBOOT.BIN": "",
				"/roms/ps3/Drop/PS3_GAME/USRDIR/EBOOT.BIN": "",
			},
			ps3,
			["Drop/"],
		);
		expect(got.map((c) => c.relPath)).toEqual(["Keep"]);
	});
});
