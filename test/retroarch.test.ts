import { describe, expect, test } from "bun:test";
import {
	coreArg,
	type Env,
	findRetroArch,
	launchFor,
} from "../src/retroarch.js";

const env = (
	files: string[],
	opts: { platform?: NodeJS.Platform; onPath?: boolean } = {},
): Env => ({
	platform: opts.platform ?? "linux",
	home: "/home/u",
	exists: (p) => files.includes(p),
	which: (cmd) =>
		opts.onPath && cmd === "retroarch" ? "/usr/bin/retroarch" : null,
});

describe("finding RetroArch", () => {
	test("the operator's folder wins, then PATH, then the Flatpak", () => {
		const flatpak = "/var/lib/flatpak/app/org.libretro.RetroArch";
		expect(
			findRetroArch(
				"/opt/ra",
				env(["/opt/ra/retroarch", flatpak], { onPath: true }),
			),
		).toEqual({
			via: "file",
			exe: "/opt/ra/retroarch",
			coresDirs: ["/opt/ra/cores"],
		});
		expect(
			findRetroArch(undefined, env([flatpak], { onPath: true }))?.via,
		).toBe("path");
		expect(findRetroArch(undefined, env([flatpak]))?.via).toBe("flatpak");
		expect(findRetroArch(undefined, env([]))).toBeUndefined();
	});

	test("Windows finds retroarch.exe only in the operator's folder", () => {
		const win = env(["C:\\RetroArch-Win64/retroarch.exe"], {
			platform: "win32",
		});
		expect(findRetroArch(undefined, win)).toBeUndefined();
		expect(findRetroArch("C:\\RetroArch-Win64", win)?.via).toBe("file");
	});
});

describe("the launch", () => {
	const flatpak = {
		via: "flatpak" as const,
		coresDirs: [
			"/home/u/.var/app/org.libretro.RetroArch/config/retroarch/cores",
		],
	};

	test("an installed core goes by its path, a missing one by its name", () => {
		const core =
			"/home/u/.var/app/org.libretro.RetroArch/config/retroarch/cores/snes9x_libretro.so";
		expect(coreArg(flatpak, "snes9x", env([core]))).toBe(core);
		expect(coreArg(flatpak, "mgba", env([core]))).toBe("mgba");
	});

	test("each RetroArch gets its own template; only a found exe is passed", () => {
		expect(launchFor(flatpak, "mgba", "/roms/gba/1/Game.gba", env([]))).toEqual(
			{
				kind: "exec",
				value: "retroarch-flatpak",
				args: [
					{ name: "core", value: "mgba" },
					{ name: "rom", value: "/roms/gba/1/Game.gba" },
				],
			},
		);
		const file = {
			via: "file" as const,
			exe: "/opt/ra/retroarch",
			coresDirs: [],
		};
		expect(launchFor(file, "mgba", "/r/Game.gba", env([])).args?.[0]).toEqual({
			name: "exe",
			value: "/opt/ra/retroarch",
		});
		const onPath = { via: "path" as const, coresDirs: [] };
		expect(launchFor(onPath, "mgba", "/r/Game.gba", env([])).value).toBe(
			"retroarch-bin",
		);
	});
});
