import { afterAll, describe, expect, test } from "bun:test";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { localFolder } from "@punktfunk/plugin-kit";
import { Effect } from "effect";
import type { Rom, RomFile } from "../src/domain/romm/client.js";
import {
	isComplete,
	layoutOf,
	missing,
	safeRel,
	sizesIn,
	writePlaylist,
} from "../src/domain/romm/layout.js";
import { registryWith } from "./registry.js";

const file = (
	id: number,
	name: string,
	extra: Partial<RomFile> = {},
): RomFile => ({
	id,
	file_name: name,
	file_size_bytes: 3,
	full_path: `psx/Game (USA)/${name}`,
	category: "game",
	...extra,
});

const rom = (extra: Partial<Rom>): Rom => ({
	id: 7,
	fs_name: "Game (USA)",
	fs_name_no_ext: "Game (USA)",
	full_path: "psx/Game (USA)",
	platform_id: 1,
	platform_slug: "psx",
	platform_fs_slug: "psx",
	...extra,
});

describe("layout", () => {
	test("a cue with its tracks opens the cue; a manual stays on the server", () => {
		const l = layoutOf(
			rom({
				files: [
					file(1, "Game (Track 1).bin"),
					file(2, "Game.cue"),
					file(3, "Manual.pdf", {
						full_path: "psx/Game (USA)/manual/Manual.pdf",
						category: "manual",
					}),
				],
			}),
			"/dl",
		);
		expect(l?.dir).toBe("/dl/psx/7");
		expect(l?.target).toBe("Game.cue");
		expect(l?.files.map((f) => f.rel)).toEqual([
			"Game (Track 1).bin",
			"Game.cue",
		]);
	});

	test("two discs without a playlist get one", () => {
		const l = layoutOf(
			rom({ files: [file(1, "Disc 2.chd"), file(2, "Disc 1.chd")] }),
			"/dl",
		);
		expect(l?.target).toBe("Game_USA_.m3u");
		expect(l?.playlist).toEqual(["Disc 1.chd", "Disc 2.chd"]);
	});

	const markers = (id: string) =>
		registryWith().platforms.get(id)?.folder?.markers ?? [];

	test("a folder-shaped game opens its marker", () => {
		const base = "ps3/Demon's Souls";
		const l = layoutOf(
			rom({
				full_path: base,
				platform_slug: "ps3",
				platform_fs_slug: "ps3",
				files: [
					file(1, "PARAM.SFO", { full_path: `${base}/PS3_GAME/PARAM.SFO` }),
					file(2, "EBOOT.BIN", {
						full_path: `${base}/PS3_GAME/USRDIR/EBOOT.BIN`,
					}),
				],
			}),
			"/dl",
			markers("ps3"),
		);
		expect(l?.target).toBe("PS3_GAME/USRDIR/EBOOT.BIN");
		expect(l?.files.map((f) => f.rel)).toEqual([
			"PS3_GAME/PARAM.SFO",
			"PS3_GAME/USRDIR/EBOOT.BIN",
		]);
	});

	test("a Wii U folder opens its code/*.rpx, not the first file", () => {
		const base = "wiiu/DKC [ARKP01]";
		const at = (rel: string) => ({ full_path: `${base}/${rel}` });
		const l = layoutOf(
			rom({
				full_path: base,
				platform_slug: "wiiu",
				platform_fs_slug: "wiiu",
				files: [
					file(1, "app.xml", at("code/app.xml")),
					file(2, "rs10_production.rpx", at("code/rs10_production.rpx")),
					file(3, "meta.xml", at("meta/meta.xml")),
				],
			}),
			"/dl",
			markers("wiiu"),
		);
		expect(l?.target).toBe("code/rs10_production.rpx");
	});

	test("a PS4 folder opens its eboot.bin", () => {
		const base = "ps4/CUSA00003";
		const at = (rel: string) => ({ full_path: `${base}/${rel}` });
		const l = layoutOf(
			rom({
				full_path: base,
				platform_slug: "ps4",
				platform_fs_slug: "ps4",
				files: [
					file(1, "param.sfo", at("sce_sys/param.sfo")),
					file(2, "game000.dat", at("game000.dat")),
					file(3, "eboot.bin", at("eboot.bin")),
				],
			}),
			"/dl",
			markers("ps4"),
		);
		expect(l?.target).toBe("eboot.bin");
	});

	test("a Switch folder boots its base, not an update or a DLC", () => {
		const base = "switch/Pokemon Scarlet";
		const at = (rel: string) => ({ full_path: `${base}/${rel}` });
		const l = layoutOf(
			rom({
				full_path: base,
				platform_slug: "switch",
				platform_fs_slug: "switch",
				files: [
					file(1, "Scarlet.DLC.nsp", at("dlc/Scarlet.DLC.nsp")),
					file(2, "Scarlet [v720896].nsp", at("update/Scarlet [v720896].nsp")),
					file(3, "Scarlet [v0].NSP", at("base/Scarlet [v0].NSP")),
				],
			}),
			"/dl",
			markers("switch"),
		);
		expect(l?.target).toBe("base/Scarlet [v0].NSP");
	});

	test("a single-file ROM, listed with or without its files", () => {
		const one = rom({
			fs_name: "Mario.sfc",
			full_path: "snes/Mario.sfc",
			platform_fs_slug: "snes",
		});
		expect(layoutOf({ ...one, files: [] }, "/dl")?.target).toBe("Mario.sfc");
		expect(
			layoutOf(
				{
					...one,
					files: [file(9, "Mario.sfc", { full_path: "snes/Mario.sfc" })],
				},
				"/dl",
			)?.files,
		).toEqual([{ id: 9, rel: "Mario.sfc", size: 3 }]);
	});

	test("a file name that climbs out of the folder refuses the whole ROM", () => {
		expect(safeRel("../x.bin")).toBeUndefined();
		expect(safeRel("C:/x.bin")).toBeUndefined();
		expect(safeRel("sub\\x.bin")).toBe("sub/x.bin");
		expect(
			layoutOf(
				rom({ files: [file(1, "../../etc/passwd", { full_path: "x" })] }),
				"/dl",
			),
		).toBeUndefined();
	});
});

describe("on disk", () => {
	const root = fs.mkdtempSync(path.join(os.tmpdir(), "romm-"));
	afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

	test("complete once every file has its size and the playlist is written", async () => {
		const l = layoutOf(
			rom({ files: [file(1, "Disc 1.chd"), file(2, "Disc 2.chd")] }),
			root,
		);
		if (!l) throw new Error("no layout");
		const sizes = () => Effect.runPromise(sizesIn(localFolder(), [l.dir]));
		expect(missing(l, await sizes()).map((f) => f.rel)).toEqual([
			"Disc 1.chd",
			"Disc 2.chd",
		]);
		fs.mkdirSync(l.dir, { recursive: true });
		fs.writeFileSync(path.join(l.dir, "Disc 1.chd"), "abc");
		fs.writeFileSync(path.join(l.dir, "Disc 2.chd"), "ab");
		expect(missing(l, await sizes()).map((f) => f.rel)).toEqual(["Disc 2.chd"]);
		fs.writeFileSync(path.join(l.dir, "Disc 2.chd"), "abc");
		expect(isComplete(l, await sizes())).toBe(false);
		await Effect.runPromise(writePlaylist(l));
		expect(isComplete(l, await sizes())).toBe(true);
		expect(fs.readFileSync(path.join(l.dir, l.target), "utf8")).toBe(
			"Disc 1.chd\nDisc 2.chd\n",
		);
	});
});
