import { afterAll, describe, expect, test } from "bun:test";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { layoutOf } from "../src/files.js";
import { coverUrl, fetchFiles, players, toEntry } from "../src/plugin.js";
import type { Env } from "../src/retroarch.js";
import type { Rom, RommClient } from "../src/romm.js";

const env: Env = {
	platform: "linux",
	home: "/home/u",
	exists: () => false,
	which: () => null,
};
const ra = { via: "path" as const, coresDirs: [] };

const rom = (extra: Partial<Rom> = {}): Rom => ({
	id: 42,
	name: "Super Metroid",
	fs_name: "Super Metroid (USA).sfc",
	fs_name_no_ext: "Super Metroid (USA)",
	fs_size_bytes: 3,
	full_path: "snes/Super Metroid (USA).sfc",
	platform_id: 2,
	platform_slug: "snes",
	platform_fs_slug: "snes",
	platform_display_name: "Super Nintendo",
	summary: "Samus returns.",
	regions: ["USA"],
	igdb_id: 1103,
	path_cover_large: "/assets/romm/resources/roms/2/42/cover/big.png?ts=1",
	metadatum: {
		genres: ["Platform"],
		developers: ["Nintendo R&D1"],
		publishers: ["Nintendo"],
		player_count: "1",
		first_release_date: Date.UTC(1994, 2, 19),
	},
	...extra,
});

describe("entries", () => {
	test("a ROM becomes a RetroArch title with RomM's cover and details", () => {
		expect(toEntry(rom(), "https://romm.lan", "/dl", ra, env)).toEqual({
			external_id: "42",
			title: "Super Metroid",
			launch: {
				kind: "exec",
				value: "retroarch-bin",
				args: [
					{ name: "core", value: "snes9x" },
					{ name: "rom", value: "/dl/snes/42/Super Metroid (USA).sfc" },
				],
			},
			art: {
				portrait:
					"https://romm.lan/assets/romm/resources/roms/2/42/cover/big.png?ts=1",
			},
			platform: "Super Nintendo",
			description: "Samus returns.",
			developer: "Nintendo R&D1",
			publisher: "Nintendo",
			release_year: 1994,
			genres: ["Platform"],
			players: 1,
			region: "USA",
			ids: { igdb: "1103" },
		});
	});

	test("no core, or a ROM gone from RomM's disk, lists nothing", () => {
		expect(
			toEntry(rom({ platform_slug: "ps3" }), "https://r", "/dl", ra, env),
		).toBeUndefined();
		expect(
			toEntry(rom({ missing_from_fs: true }), "https://r", "/dl", ra, env),
		).toBeUndefined();
	});

	test("player counts and covers", () => {
		expect(players("1-4")).toBe(4);
		expect(players("")).toBeUndefined();
		expect(
			coverUrl(
				"https://r",
				rom({ path_cover_large: "", url_cover: "https://x/c.jpg" }),
			),
		).toBe("https://x/c.jpg");
		expect(
			coverUrl(
				"https://r",
				rom({ path_cover_large: null, url_cover: "file:///c" }),
			),
		).toBeUndefined();
	});
});

describe("download", () => {
	const root = fs.mkdtempSync(path.join(os.tmpdir(), "romm-fetch-"));
	afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

	test("fetches only what is missing, by file id, then writes the playlist", async () => {
		const disc = (id: number, name: string) => ({
			id,
			file_name: name,
			file_size_bytes: 3,
			full_path: `psx/Game/${name}`,
			category: "game",
		});
		const r = rom({
			id: 5,
			fs_name: "Game",
			fs_name_no_ext: "Game",
			full_path: "psx/Game",
			platform_slug: "psx",
			platform_fs_slug: "psx",
			files: [disc(11, "Disc 1.chd"), disc(12, "Disc 2.chd")],
		});
		const layout = layoutOf(r, root);
		if (!layout) throw new Error("no layout");
		fs.mkdirSync(layout.dir, { recursive: true });
		fs.writeFileSync(path.join(layout.dir, "Disc 1.chd"), "abc");
		const asked: string[] = [];
		const client = {
			download: async (p: string, dest: string) => {
				asked.push(p);
				fs.writeFileSync(dest, "abc");
			},
		} as unknown as RommClient;
		await fetchFiles(client, 5, layout);
		expect(asked).toEqual(["/api/roms/12/files/content/Disc%202.chd"]);
		expect(fs.readFileSync(path.join(layout.dir, "Game.m3u"), "utf8")).toBe(
			"Disc 1.chd\nDisc 2.chd\n",
		);
	});
});
