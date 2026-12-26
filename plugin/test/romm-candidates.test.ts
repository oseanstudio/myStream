import { describe, expect, test } from "bun:test";
import { resolveConfig } from "@rom-manager/contract";
import type { DetectedEmulator } from "../src/domain/emulators.js";
import { computeDesired } from "../src/domain/reconcile.js";
import {
	externalIdFor,
	platformOfRom,
	players,
	romIdOf,
	rommCandidates,
} from "../src/domain/romm/candidates.js";
import type { Rom } from "../src/domain/romm/client.js";
import { noSizes } from "../src/domain/romm/layout.js";
import { registryWith } from "./registry.js";

const RA: DetectedEmulator = {
	id: "retroarch",
	name: "RetroArch",
	kind: "native",
	exe: "/usr/bin/retroarch",
	cores: ["snes9x"],
};

const PCSX2: DetectedEmulator = {
	id: "pcsx2",
	name: "PCSX2",
	kind: "native",
	exe: "/usr/bin/pcsx2-qt",
};

const reg = (detected: DetectedEmulator[]) =>
	registryWith(...detected.map((d) => d.id));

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
	age_ratings: ["ESRB E"],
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
		registry: registryWith("retroarch", "pcsx2"),
		sizes: noSizes,
	});

const desired = (roms: Rom[], detected: DetectedEmulator[]) => {
	const built = build(roms);
	return computeDesired({
		config: resolveConfig({}),
		scan: built.candidates,
		detected,
		registry: reg(detected),
		skipped: built.skipped,
	});
};

describe("slugs and ids", () => {
	test("RomM slugs land on registry platforms", () => {
		const r = registryWith();
		const id = (s: string) => r.find(s)?.id;
		expect(id("ps2")).toBe("ps2");
		expect(id("psx")).toBe("psx");
		expect(id("ngc")).toBe("ngc");
		expect(id("genesis-slash-megadrive")).toBe("genesis");
		expect(id("turbografx16--1")).toBe("tg16");
		expect(id("pokemon-mini")).toBeUndefined();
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
				kind: "emulator",
				value: "retroarch",
				args: [
					{ name: "platform", value: "snes" },
					{ name: "file", value: "/dl/snes/42/Super Metroid (USA).sfc" },
					{ name: "core", value: "snes9x" },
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
			age_ratings: ["ESRB E"],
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
		expect(entries[0]?.launch).toMatchObject({
			kind: "emulator",
			value: "pcsx2",
		});
		expect(
			entries[0]?.launch?.args?.some(
				(a) => a.value === "/dl/ps2/7/Okami (USA).iso",
			),
		).toBe(true);
	});

	test("an arcade set RomM 5.5 lists apart still plays as arcade; a board does not", () => {
		const r = reg([RA]);
		const on = (slug: string) =>
			platformOfRom(r, rom({ platform_slug: slug, platform_fs_slug: slug }));
		expect(on("fbneo")?.id).toBe("arcade");
		expect(on("mame")?.id).toBe("arcade");
		expect(on("naomi")).toBeUndefined();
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
			["romm/romm.lan/3", "no copy of rpcs3 on this host"],
		]);
	});
});
