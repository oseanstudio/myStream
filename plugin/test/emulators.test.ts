import { describe, expect, test } from "bun:test";
import {
	blockedPaths,
	type DetectEnv,
	detectEmulator,
	type EmulatorDef,
	emulatorById,
	resolveEmulators,
	wantedDirs,
} from "../src/domain/emulators.js";
import type { Os } from "../src/domain/quote.js";

const env = (o: {
	os?: Os;
	which?: Record<string, string>;
	files?: string[];
	/** Paths that are THERE but unreadable — the Windows per-user-profile case. */
	denied?: string[];
	flatpaks?: string[];
	dirs?: Record<string, string[]>;
	/** Extra profile roots, to exercise the per-profile fan-out. */
	profiles?: string[];
}): DetectEnv => ({
	os: o.os ?? "linux",
	which: (c) => o.which?.[c] ?? null,
	access: (p) =>
		(o.files ?? []).includes(p)
			? "ok"
			: (o.denied ?? []).includes(p)
				? "denied"
				: "missing",
	flatpakInstalled: (id) => (o.flatpaks ?? []).includes(id),
	listDir: (p) => o.dirs?.[p] ?? [],
	candidates: (p) =>
		(o.profiles ?? ["C:\\Users\\u"]).map((root) =>
			p
				.replace(/^~/, "/home/u")
				.replace(/%APPDATA%/, `${root}\\AppData\\Roaming`)
				.replace(/%LOCALAPPDATA%/, `${root}\\AppData\\Local`),
		),
});

const retroarch = emulatorById("retroarch")!;
const ppsspp = emulatorById("ppsspp")!;
const dolphin = emulatorById("dolphin")!;

describe("detectEmulator", () => {
	test("RetroArch on PATH, cores scanned + quoted exe token", () => {
		const d = detectEmulator(
			retroarch,
			env({
				which: { retroarch: "/usr/bin/retroarch" },
				dirs: {
					"/home/u/.config/retroarch/cores": [
						"snes9x_libretro.so",
						"mgba_libretro.so",
						"notes.txt",
					],
				},
			}),
		);
		expect(d?.via).toBe("path");
		expect(d?.exeToken).toBe("'/usr/bin/retroarch'");
		expect(d?.coresDir).toBe("/home/u/.config/retroarch/cores");
		expect(d?.cores).toEqual(["mgba", "snes9x"]);
	});

	test("RetroArch via Flatpak when not on PATH", () => {
		const d = detectEmulator(
			retroarch,
			env({
				flatpaks: ["org.libretro.RetroArch"],
				dirs: {
					"/home/u/.var/app/org.libretro.RetroArch/config/retroarch/cores": [
						"snes9x_libretro.so",
					],
				},
			}),
		);
		expect(d?.via).toBe("flatpak");
		expect(d?.exeToken).toBe("flatpak run org.libretro.RetroArch");
		expect(d?.appId).toBe("org.libretro.RetroArch");
		expect(d?.cores).toEqual(["snes9x"]);
	});

	test("Windows path with spaces is double-quoted", () => {
		const d = detectEmulator(
			ppsspp,
			env({
				os: "windows",
				files: ["C:\\Program Files\\PPSSPP\\PPSSPPWindows64.exe"],
			}),
		);
		expect(d?.via).toBe("file");
		expect(d?.exeToken).toBe(
			'"C:\\Program Files\\PPSSPP\\PPSSPPWindows64.exe"',
		);
	});

	test("returns null when not installed", () => {
		expect(detectEmulator(dolphin, env({}))).toBeNull();
	});
});

describe("per-user-profile detection", () => {
	const ryujinx = emulatorById("ryujinx")!;

	test("%APPDATA% is tried against every real profile, not just one", () => {
		// The runner's own profile holds nothing; the operator's holds Ryujinx.
		const d = detectEmulator(
			ryujinx,
			env({
				os: "windows",
				profiles: [
					"C:\\Windows\\ServiceProfiles\\LocalService",
					"C:\\Users\\e",
				],
				files: ["C:\\Users\\e\\AppData\\Roaming\\Ryujinx\\Ryujinx.exe"],
			}),
		);
		expect(d?.via).toBe("file");
		expect(d?.exePath).toBe(
			"C:\\Users\\e\\AppData\\Roaming\\Ryujinx\\Ryujinx.exe",
		);
	});

	test("a denied path is not a detection, and is reported by directory", () => {
		const denied = "C:\\Users\\e\\AppData\\Roaming\\Ryujinx\\Ryujinx.exe";
		const e = env({
			os: "windows",
			profiles: ["C:\\Users\\e"],
			denied: [denied],
		});

		expect(detectEmulator(ryujinx, e)).toBeNull();

		const blocked = blockedPaths(e, [ryujinx]);
		expect(blocked).toEqual([
			{ path: "C:\\Users\\e\\AppData\\Roaming\\Ryujinx" },
		]);
	});

	test("a merely absent path raises no blocked row", () => {
		const e = env({ os: "windows", profiles: ["C:\\Users\\e"] });
		expect(blockedPaths(e, [ryujinx])).toEqual([]);
	});
});

describe("folder requests", () => {
	test("name configured roots and emulator folders before existence checks", () => {
		const dirs = wantedDirs(
			env({ os: "windows", profiles: ["C:\\Users\\e"] }),
			{
				roots: [{ dir: " D:\\ROMs\\SNES ", platform: "snes" }],
				emulators: [],
			},
		);
		expect(dirs).toEqual(
			expect.arrayContaining([
				"D:\\ROMs\\SNES",
				"C:\\Users\\e\\AppData\\Roaming\\Ryujinx",
				"C:\\Users\\e\\AppData\\Roaming\\RetroArch\\cores",
			]),
		);
	});
});

describe("an entry that reuses a built-in id", () => {
	const entry = (linux: string[], windows: string[] = []): EmulatorDef => ({
		id: "eden",
		name: "My Eden",
		detect: { linux, windows },
		template: "{exe} -f {rom}",
		supportsArchives: false,
	});
	const eden = (e: EmulatorDef) =>
		resolveEmulators([e]).get("eden") as EmulatorDef;

	test("with no paths of its own, the installed copy is still found", () => {
		const found = detectEmulator(
			eden(entry([])),
			env({ flatpaks: ["dev.eden_emu.eden"] }),
		);
		expect(found?.via).toBe("flatpak");
		// The command is the entry's, the paths are the built-in's too.
		expect(found?.template).toBe("{exe} -f {rom}");
		expect(found?.name).toBe("My Eden");
	});

	test("its own path is tried first, and the built-in's follow when it is not there", () => {
		const def = eden(entry(["/opt/eden/eden"]));
		expect(def.detect.linux).toEqual([
			"/opt/eden/eden",
			"eden",
			"flatpak:dev.eden_emu.eden",
		]);
		const both = env({
			files: ["/opt/eden/eden"],
			flatpaks: ["dev.eden_emu.eden"],
		});
		expect(detectEmulator(def, both)?.exePath).toBe("/opt/eden/eden");
		const gone = env({ flatpaks: ["dev.eden_emu.eden"] });
		expect(detectEmulator(def, gone)?.via).toBe("flatpak");
	});

	test("a portable Windows copy is found where Eden usually lands, or at the entry's path", () => {
		const usual = "C:\\Users\\u\\AppData\\Roaming\\eden\\eden.exe";
		const builtin = emulatorById("eden") as EmulatorDef;
		expect(
			detectEmulator(builtin, env({ os: "windows", files: [usual] }))?.exePath,
		).toBe(usual);
		const own = "D:\\Games\\Eden\\eden.exe";
		expect(
			detectEmulator(
				eden(entry([], [own])),
				env({ os: "windows", files: [own] }),
			)?.exePath,
		).toBe(own);
	});

	test("an entry for an id that is not built in is taken as written", () => {
		const custom = { ...entry([]), id: "custom-eden" };
		expect(resolveEmulators([custom]).get("custom-eden")).toEqual(custom);
	});
});
