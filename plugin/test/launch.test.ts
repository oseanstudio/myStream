import { describe, expect, test } from "bun:test";
import type { DetectedEmulator } from "../src/domain/emulators.js";
import { resolveLaunch, splitExtraArgs } from "../src/domain/launch.js";
import type { RomCandidate } from "../src/domain/scanner.js";
import { platform } from "./registry.js";

const cand: RomCandidate = {
	platform: "snes",
	rootDir: "/roms",
	absPath: "/roms/A game.sfc",
	relPath: "A game.sfc",
	ext: ".sfc",
	stem: "A game",
	isArchive: false,
	isFolder: false,
	gameDir: "/roms",
};
const RA: DetectedEmulator = {
	id: "retroarch",
	name: "RetroArch",
	kind: "flatpak",
	exe: "flatpak run org.libretro.RetroArch",
	cores: ["snes9x"],
};

const resolve = (
	launch: { emulator: string; core?: string; extraArgs?: string },
	detected = [RA],
) =>
	resolveLaunch({
		platform: platform("snes", "retroarch"),
		candidate: cand,
		launch,
		detected: new Map(detected.map((d) => [d.id, d])),
		archives: (id) => id === "retroarch",
		custom: new Map(),
		catalog: (id) => ["retroarch", "snes9x"].includes(id),
	});

describe("a launch plan", () => {
	test("is the emulator, the system, the game and its core, without extra arguments", () => {
		expect(
			resolve({
				emulator: "retroarch",
				core: "snes9x",
				extraArgs: '--verbose "a b"',
			}),
		).toEqual({
			ok: true,
			warnings: [
				"extra arguments left out: RetroArch is started by the host, which takes none",
			],
			plan: {
				kind: "emulator",
				value: "retroarch",
				args: [
					{ name: "platform", value: "snes" },
					{ name: "file", value: "/roms/A game.sfc" },
					{ name: "core", value: "snes9x" },
				],
			},
		});
	});

	test("warns of a core RetroArch lacks, and refuses an emulator with no copy", () => {
		const r = resolve({ emulator: "retroarch", core: "bsnes" });
		expect(r.ok && r.warnings).toEqual([
			'core "bsnes" is not installed in RetroArch yet',
		]);
		expect(resolve({ emulator: "snes9x" })).toEqual({
			ok: false,
			reason: "no copy of snes9x on this host",
		});
		expect(resolve({ emulator: "nope" })).toEqual({
			ok: false,
			reason: 'unknown emulator "nope"',
		});
	});

	test("splits extra arguments as a shell would, quotes kept whole", () => {
		expect(splitExtraArgs(`-a 'b c' "d"`)).toEqual(["-a", "b c", "d"]);
		expect(splitExtraArgs(undefined)).toEqual([]);
	});
});
