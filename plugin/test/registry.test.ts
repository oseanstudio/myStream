import { describe, expect, test } from "bun:test";
import { detectedFromHost } from "../src/domain/emulators.js";
import { idSpelling, makeRegistry } from "../src/domain/registry.js";
import { migrateIds } from "../src/migrate.js";
import { payload, registryWith } from "./registry.js";

describe("the host's registry", () => {
	test("a system's default is its most preferred emulator with a copy here", () => {
		// GBA: mGBA, then RetroArch, then ares.
		expect(registryWith().platforms.get("gba")?.defaultLaunch.emulator).toBe(
			"mgba",
		);
		expect(
			registryWith("retroarch").platforms.get("gba")?.defaultLaunch,
		).toEqual({
			emulator: "retroarch",
			core: "mgba",
		});
		// Switch: nothing installable, the first ranked still names it.
		expect(registryWith().platforms.get("switch")?.defaultLaunch.emulator).toBe(
			"ryujinx",
		);
		expect(
			registryWith("eden").platforms.get("switch")?.defaultLaunch.emulator,
		).toBe("eden");
	});

	test("every word a source uses finds its system", () => {
		const r = registryWith();
		for (const [word, id] of [
			["gc", "ngc"],
			["ngc", "ngc"],
			["Nintendo - GameCube", "ngc"],
			["gamecube", "ngc"],
			["ps1", "psx"],
			["PSX", "psx"],
			["dreamcast", "dc"],
			["megadrive", "genesis"],
			["vita", "psvita"],
		] as const) {
			expect(r.find(word)?.id).toBe(id);
		}
		expect(r.find("pokemon-mini")).toBeUndefined();
	});

	test("an operator's own platform replaces the catalog's, under its new id", () => {
		const r = makeRegistry(
			payload,
			[],
			[
				{
					id: "gamecube",
					name: "Mine",
					extensions: [".iso"],
					defaultLaunch: { emulator: "dolphin" },
				},
			],
		);
		expect(r.platforms.get("ngc")?.name).toBe("Mine");
	});

	test("title ids keep the old spelling of five systems", () => {
		expect(idSpelling("psx")).toBe("ps1");
		expect(idSpelling("ngc")).toBe("gamecube");
		expect(idSpelling("snes")).toBe("snes");
	});
});

describe("the host's copies", () => {
	test("one per emulator: its own install first, else the first it found", () => {
		const got = detectedFromHost([
			{
				id: "pcsx2",
				name: "PCSX2",
				managed: { exe: "flatpak run net.pcsx2.PCSX2" },
				detected: [{ kind: "native", exe: "/usr/bin/pcsx2-qt" }],
			},
			{
				id: "retroarch",
				name: "RetroArch",
				detected: [
					{
						kind: "flatpak",
						exe: "flatpak run org.libretro.RetroArch",
						config_root: "/r",
					},
				],
				cores: ["snes9x", 3],
			},
			{ id: "eden", name: "Eden", detected: [] },
			"junk",
		]);
		expect(got).toEqual([
			{
				id: "pcsx2",
				name: "PCSX2",
				kind: "managed",
				exe: "flatpak run net.pcsx2.PCSX2",
				configRoot: null,
				cores: null,
			},
			{
				id: "retroarch",
				name: "RetroArch",
				kind: "flatpak",
				exe: "flatpak run org.libretro.RetroArch",
				configRoot: "/r",
				cores: ["snes9x"],
			},
		]);
		expect(detectedFromHost(null)).toEqual([]);
	});
});

describe("config migration", () => {
	test("platform ids move to hermir's, once; per-game choices stay keyed by title", () => {
		const before = {
			roots: [{ dir: "/r/gc", platform: "gamecube" }, { dir: "/r/all" }],
			platformLaunch: {
				ps1: { emulator: "duckstation" },
				snes: { emulator: "retroarch" },
			},
			gameOverrides: { "ps1/Crash.cue": { exclude: true } },
			sync: { closeOnEnd: true, watch: false },
		};
		const after = migrateIds(before) as typeof before;
		expect(after.roots).toEqual([
			{ dir: "/r/gc", platform: "ngc" },
			{ dir: "/r/all" },
		]);
		expect(Object.keys(after.platformLaunch)).toEqual(["psx", "snes"]);
		expect(after.gameOverrides).toEqual(before.gameOverrides);
		expect(after.sync as unknown).toEqual({ watch: false });
		// Nothing left to change: the same object back.
		expect(migrateIds(after)).toBe(after);
	});
});
