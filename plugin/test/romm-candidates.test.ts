import { describe, expect, test } from "bun:test";
import { resolveConfig } from "@rom-manager/contract";
import {
	type DetectedEmulator,
	emulatorById,
} from "../src/domain/emulators.js";
import { resolvePlatforms } from "../src/domain/platforms.js";
import { computeDesired } from "../src/domain/reconcile.js";
import {
	externalIdFor,
	players,
	romIdOf,
	rommCandidates,
} from "../src/domain/romm/candidates.js";
import type { Rom } from "../src/domain/romm/client.js";
import { platformIdForSlug } from "../src/domain/romm/platforms.js";

const RA: DetectedEmulator = {
	id: "retroarch",
	name: "RetroArch",
	template: "{exe} -f -L {core} {rom}",
	supportsArchives: true,
	exeToken: "'/usr/bin/retroarch'",
	exePath: "/usr/bin/retroarch",
	via: "path",
	coresDir: "/cores",
	cores: ["snes9x"],
};

const PCSX2: DetectedEmulator = {
	id: "pcsx2",
	name: "PCSX2",
	template: emulatorById("pcsx2")?.template ?? "",
	supportsArchives: false,
	exeToken: "'/usr/bin/pcsx2-qt'",
	exePath: "/usr/bin/pcsx2-qt",
	via: "file",
};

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
	merged_screenshots: ["/assets/romm/resources/roms/2/42/screenshots/0.jpg"],
	metadatum: {
		genres: ["Platform"],
		developers: ["Nintendo R&D1"],
		publishers: ["Nintendo"],
		player_count: "1",
		first_release_date: Date.UTC(1994, 2, 19),
	},
	...extra,
});

const build = (roms: Rom[]) =>
	rommCandidates({
		roms,
		base: "https://romm.lan",
		serverKey: "romm.lan",
		root: "/dl",
		platforms: resolvePlatforms(undefined),
	});

const desired = (roms: Rom[], detected: DetectedEmulator[]) => {
	const built = build(roms);
	return computeDesired({
		config: resolveConfig({}),
		scan: built.candidates,
		detected,
		os: "linux",
		skipped: built.skipped,
	});
};

describe("slugs and ids", () => {
	test("RomM slugs land on registry platforms", () => {
		expect(platformIdForSlug("ps2")).toBe("ps2");
		expect(platformIdForSlug("psx")).toBe("ps1");
		expect(platformIdForSlug("ngc")).toBe("gamecube");
		expect(platformIdForSlug("genesis-slash-megadrive")).toBe("genesis");
		expect(platformIdForSlug("turbografx16--1", "tg16")).toBe("pcengine");
		expect(platformIdForSlug("weird", "psp")).toBe("psp");
		expect(platformIdForSlug("pokemon-mini")).toBeUndefined();
	});

	test("external ids carry the server and survive a round trip", () => {
		expect(externalIdFor("romm.lan", 42)).toBe("romm/romm.lan/42");
		expect(romIdOf("romm/romm.lan/42")).toEqual({
			serverKey: "romm.lan",
			romId: 42,
		});
		expect(romIdOf("snes/Chrono Trigger (USA).sfc")).toBeUndefined();
		expect(players("1-4")).toBe(4);
		expect(players("")).toBeUndefined();
	});
});

describe("RomM titles in the library", () => {
	test("a SNES ROM becomes a RetroArch title with RomM's name, details and art", () => {
		const { entries, report } = desired([rom()], [RA]);
		expect(report.skipped).toEqual([]);
		expect(entries).toHaveLength(1);
		expect(entries[0]).toMatchObject({
			external_id: "romm/romm.lan/42",
			title: "Super Metroid",
			launch: {
				kind: "exec",
				value: "retroarch-bin-retroarch",
				args: [
					{ name: "core", value: "/cores/snes9x_libretro.so" },
					{ name: "rom", value: "/dl/snes/42/Super Metroid (USA).sfc" },
				],
			},
			art: {
				portrait:
					"https://romm.lan/assets/romm/resources/roms/2/42/cover/big.png?ts=1",
				hero: "https://romm.lan/assets/romm/resources/roms/2/42/screenshots/0.jpg",
			},
			platform: "SNES",
			description: "Samus returns.",
			developer: "Nintendo R&D1",
			publisher: "Nintendo",
			release_year: 1994,
			genres: ["Platform"],
			players: 1,
			region: "USA",
			ids: {
				igdb: "1103",
				libretro:
					"Nintendo - Super Nintendo Entertainment System/Super Metroid (USA)",
			},
			detect: { install_dir: "/dl/snes/42" },
		});
	});

	test("a PS2 ISO starts in a detected PCSX2, like a local one", () => {
		const ps2 = rom({
			id: 7,
			name: "Okami",
			fs_name: "Okami (USA).iso",
			fs_name_no_ext: "Okami (USA)",
			full_path: "ps2/Okami (USA).iso",
			platform_slug: "ps2",
			platform_fs_slug: "ps2",
			files: [
				{
					id: 70,
					file_name: "Okami (USA).iso",
					file_size_bytes: 9,
					full_path: "ps2/Okami (USA).iso",
					category: "game",
				},
			],
		});
		const { entries } = desired([ps2], [RA, PCSX2]);
		expect(entries).toHaveLength(1);
		expect(entries[0]?.launch).toMatchObject({ kind: "exec", value: "pcsx2" });
		expect(
			entries[0]?.launch?.args?.some(
				(a) => a.value === "/dl/ps2/7/Okami (USA).iso",
			),
		).toBe(true);
	});

	test("what cannot be listed is reported, never silently dropped", () => {
		const { entries, report } = desired(
			[
				rom({
					id: 1,
					platform_slug: "pokemon-mini",
					platform_fs_slug: "pokemon-mini",
				}),
				rom({ id: 2, missing_from_fs: true }),
				rom({
					id: 3,
					platform_slug: "ps3",
					platform_fs_slug: "ps3",
					fs_name: "Game",
					full_path: "ps3/Game",
				}),
				rom({ id: 4, fs_size_bytes: 0 }),
				rom({
					id: 6,
					platform_slug: "ps4",
					platform_fs_slug: "ps4",
					fs_name: "Game.pkg",
					fs_name_no_ext: "Game",
					full_path: "ps4/Game.pkg",
				}),
				rom({
					id: 5,
					platform_slug: "wiiu",
					platform_fs_slug: "wiiu",
					fs_name: "Sports (DLC)",
					full_path: "wiiu/Sports (DLC)",
					files: ["code/app.xml", "meta/meta.xml"].map((rel, i) => ({
						id: 50 + i,
						file_name: rel.split("/")[1] ?? rel,
						file_size_bytes: 3,
						full_path: `wiiu/Sports (DLC)/${rel}`,
						category: null,
					})),
				}),
			],
			[RA],
		);
		expect(entries).toHaveLength(0);
		expect(report.skipped.map((s) => [s.external_id, s.reason])).toEqual([
			["romm/romm.lan/1", 'RomM platform "pokemon-mini" has no emulator here'],
			["romm/romm.lan/2", "RomM lists it but no longer has its files"],
			["romm/romm.lan/4", "RomM has only an empty file or folder for it"],
			["romm/romm.lan/6", ".pkg is not a file this platform's emulator opens"],
			["romm/romm.lan/5", "no game file in this folder — a DLC or an update"],
			["romm/romm.lan/3", 'emulator "rpcs3" not detected'],
		]);
	});
});
