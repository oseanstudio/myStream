import { describe, expect, test } from "bun:test";
import {
	type DetectEnv,
	managedDetected,
	resolveEmulators,
} from "../src/domain/emulators.js";
import type { Os } from "../src/domain/quote.js";

const defs = resolveEmulators(undefined);

const env = (o: { os?: Os; dirs?: Record<string, string[]> }): DetectEnv => ({
	os: o.os ?? "linux",
	which: () => null,
	access: (p) => (o.dirs?.[p] ? "ok" : "missing"),
	flatpakInstalled: () => false,
	listDir: (p) => o.dirs?.[p] ?? [],
	candidates: (p) => [p.replace(/^~/, "/home/u")],
});

const RA_CORES =
	"/home/u/.var/app/org.libretro.RetroArch/config/retroarch/cores";

describe("emulators the host installed", () => {
	test("a Flatpak launches through the registry's own template", () => {
		const [d] = managedDetected(
			[{ id: "pcsx2", exe: "flatpak run net.pcsx2.PCSX2" }],
			defs,
			env({}),
		);
		expect(d).toMatchObject({
			id: "pcsx2",
			via: "flatpak",
			appId: "net.pcsx2.PCSX2",
			exeToken: "flatpak run net.pcsx2.PCSX2",
			template: defs.get("pcsx2")?.template,
		});
		expect(d?.cores).toBeUndefined();
	});

	test("a Flatpak RetroArch's cores come from its own folder, and none is a list", () => {
		const row = { id: "retroarch", exe: "flatpak run org.libretro.RetroArch" };
		const [fresh] = managedDetected([row], defs, env({}));
		expect(fresh).toMatchObject({ via: "flatpak", cores: [] });
		expect(fresh?.coresDir).toBeUndefined();
		const [stocked] = managedDetected(
			[row],
			defs,
			env({
				dirs: {
					"/home/u/.config/retroarch/cores": ["snes9x_libretro.so"],
					[RA_CORES]: ["melonds_libretro.so", "mupen64plus_next_libretro.so"],
				},
			}),
		);
		expect(stocked).toMatchObject({
			coresDir: RA_CORES,
			cores: ["melonds", "mupen64plus_next"],
		});
	});

	test("a program launches by its path, with a managed RetroArch's cores beside it", () => {
		const cores =
			"C:\\ProgramData\\punktfunk\\emulators\\retroarch\\app\\cores";
		const rows = managedDetected(
			[
				{
					id: "retroarch",
					exe: "C:\\ProgramData\\punktfunk\\emulators\\retroarch\\app\\retroarch.exe",
				},
				{
					id: "dolphin",
					exe: "C:\\ProgramData\\punktfunk\\emulators\\dolphin\\app\\Dolphin.exe",
				},
				{ id: "nope", exe: "C:\\x\\nope.exe" },
			],
			defs,
			env({ os: "windows", dirs: { [cores]: ["snes9x_libretro.dll"] } }),
		);
		expect(rows.map((r) => r.id)).toEqual(["retroarch", "dolphin"]);
		expect(rows[0]).toMatchObject({
			via: "file",
			exePath:
				"C:\\ProgramData\\punktfunk\\emulators\\retroarch\\app\\retroarch.exe",
			coresDir: cores,
			cores: ["snes9x"],
		});
		expect(rows[1]?.coresDir).toBeUndefined();
	});
});
