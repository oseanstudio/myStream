import { describe, expect, test } from "bun:test";
import { managedDetected, resolveEmulators } from "../src/domain/emulators.js";

const defs = resolveEmulators(undefined);

describe("emulators the host installed", () => {
	test("a Flatpak launches through the registry's own template", () => {
		const [d] = managedDetected(
			[{ id: "pcsx2", exe: "flatpak run net.pcsx2.PCSX2" }],
			defs,
			"linux",
		);
		expect(d).toMatchObject({
			id: "pcsx2",
			via: "flatpak",
			appId: "net.pcsx2.PCSX2",
			exeToken: "flatpak run net.pcsx2.PCSX2",
			template: defs.get("pcsx2")?.template,
		});
	});

	test("a program launches by its path, with a managed RetroArch's cores beside it", () => {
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
			"windows",
		);
		expect(rows.map((r) => r.id)).toEqual(["retroarch", "dolphin"]);
		expect(rows[0]).toMatchObject({
			via: "file",
			exePath:
				"C:\\ProgramData\\punktfunk\\emulators\\retroarch\\app\\retroarch.exe",
			coresDir: "C:\\ProgramData\\punktfunk\\emulators\\retroarch\\app\\cores",
		});
		expect(rows[1]?.coresDir).toBeUndefined();
	});
});
