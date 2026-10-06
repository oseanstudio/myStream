// The launch plan is what the host turns into an argv, so what matters here is that every value
// travels as its own argument and that a template nobody declared is never named.
import { describe, expect, test } from "bun:test";
import { manifest } from "../../tools/gen-manifest.js";
import {
	type DetectedEmulator,
	EMULATORS,
	type EmulatorDef,
	emulatorById,
	flatpakTemplate,
	isCommand,
	pathTemplate,
} from "../src/domain/emulators.js";
import { resolveLaunch, splitExtraArgs } from "../src/domain/launch.js";
import type { Platform } from "../src/domain/platforms.js";
import type { RomCandidate } from "../src/domain/scanner.js";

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

const platform = { id: "snes", name: "SNES" } as unknown as Platform;

const candidate = (name = "Chrono Trigger (USA).sfc"): RomCandidate =>
	({
		platform: "snes",
		rootDir: "/roms/snes",
		absPath: `/roms/snes/${name}`,
		relPath: name,
		ext: ".sfc",
		isArchive: false,
		gameDir: "/roms/snes",
	}) as unknown as RomCandidate;

const resolve = (
	launch: { emulator: string; core?: string; extraArgs?: string },
	detected: DetectedEmulator[] = [RA],
	defs: EmulatorDef[] = [],
) =>
	resolveLaunch({
		platform,
		candidate: candidate(),
		launch,
		detected: new Map(detected.map((d) => [d.id, d])),
		defs: new Map(defs.map((d) => [d.id, d])),
		os: "linux",
	});

describe("resolveLaunch", () => {
	test("a registry command on PATH runs by name and passes each value separately", () => {
		const r = resolve({ emulator: "retroarch", core: "snes9x" });
		expect(r.ok && r.plan).toEqual({
			template: "retroarch-bin-retroarch",
			args: [
				{ name: "core", value: "/cores/snes9x_libretro.so" },
				{ name: "rom", value: "/roms/snes/Chrono Trigger (USA).sfc" },
			],
		});
	});

	test("any other program is passed as a path the operator granted", () => {
		const own: DetectedEmulator = {
			...RA,
			via: "file",
			exePath: "/opt/emu/retroarch",
		};
		const r = resolve({ emulator: "retroarch", core: "snes9x" }, [own]);
		expect(r.ok && r.plan.template).toBe("retroarch");
		expect(r.ok && r.plan.args[0]).toEqual({
			name: "exe",
			value: "/opt/emu/retroarch",
		});
	});

	test("every template a launch can name is in the shipped manifest", async () => {
		const pkg = await Bun.file(
			new URL("../package.json", import.meta.url),
		).json();
		expect(pkg.punktfunk).toEqual(manifest());
		for (const e of EMULATORS) {
			for (const cmd of e.detect.linux.filter(isCommand)) {
				expect(pkg.punktfunk.exec[pathTemplate(e.id, cmd)]?.exe).toBe(cmd);
			}
		}
	});

	test("a Flatpak emulator uses the template that bakes its app id, and passes no program", () => {
		const flatpak: DetectedEmulator = {
			...RA,
			via: "flatpak",
			appId: "org.libretro.RetroArch",
			exeToken: "flatpak run org.libretro.RetroArch",
			exePath: undefined,
		};
		const r = resolve({ emulator: "retroarch", core: "snes9x" }, [flatpak]);
		expect(r.ok && r.plan.template).toBe("retroarch-flatpak");
		expect(r.ok && r.plan.args.map((a) => a.name)).toEqual(["core", "rom"]);
	});

	test("each Flatpak the registry names has its own declared template", () => {
		const ryujinx = emulatorById("ryujinx") as EmulatorDef;
		const exec = manifest().exec;
		expect(flatpakTemplate(ryujinx, "io.github.ryubing.Ryujinx")).toBe(
			"ryujinx-flatpak",
		);
		expect(flatpakTemplate(ryujinx, "org.ryujinx.Ryujinx")).toBe(
			"ryujinx-flatpak-2",
		);
		expect(exec["ryujinx-flatpak-2"]?.args.slice(0, 2)).toEqual([
			"run",
			"org.ryujinx.Ryujinx",
		]);
	});

	test("the operator's extra flags each become their own argument", () => {
		const r = resolve({
			emulator: "retroarch",
			core: "snes9x",
			extraArgs: '--verbose --config "/my configs/ra.cfg"',
		});
		expect(r.ok && r.plan.args.filter((a) => a.name === "extra")).toEqual([
			{ name: "extra", value: "--verbose" },
			{ name: "extra", value: "--config" },
			{ name: "extra", value: "/my configs/ra.cfg" },
		]);
	});

	test("an operator's own emulator runs through the generic custom template", () => {
		const def = {
			id: "custom-mine",
			name: "Mine",
			detect: { linux: [], windows: [] },
			template: "/opt/mine/run.sh --rom {rom}",
			supportsArchives: false,
		} as unknown as EmulatorDef;
		const r = resolve({ emulator: "custom-mine" }, [], [def]);
		expect(r.ok && r.plan).toEqual({
			template: "custom",
			args: [
				{ name: "exe", value: "/opt/mine/run.sh" },
				{ name: "args", value: "--rom" },
				{ name: "args", value: "/roms/snes/Chrono Trigger (USA).sfc" },
			],
		});
	});

	test("a missing core or an unknown emulator is skipped with a reason", () => {
		expect(resolve({ emulator: "retroarch" })).toEqual({
			ok: false,
			reason: "no core configured for snes",
		});
		expect(resolve({ emulator: "nope" }, [], [])).toEqual({
			ok: false,
			reason: 'unknown emulator "nope"',
		});
	});
});

describe("splitExtraArgs", () => {
	test("keeps a quoted run whole and drops empty ones", () => {
		expect(splitExtraArgs(`-a "b c" 'd e' f`)).toEqual([
			"-a",
			"b c",
			"d e",
			"f",
		]);
		expect(splitExtraArgs(undefined)).toEqual([]);
		expect(splitExtraArgs("   ")).toEqual([]);
	});
});
