import { afterAll, describe, expect, test } from "bun:test";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import type { DetectedEmulator } from "../src/domain/emulators.js";
import {
	ensureFirmware,
	type FirmwareClient,
	firmwareDirs,
} from "../src/domain/romm/firmware.js";

const det = (over: Partial<DetectedEmulator>): DetectedEmulator => ({
	id: "pcsx2",
	name: "PCSX2",
	template: "{exe} -- {rom}",
	supportsArchives: false,
	exeToken: "x",
	via: "path",
	...over,
});

describe("firmware folders", () => {
	test("follow how the emulator was found", () => {
		const linux = { os: "linux" as const, home: "/home/u" };
		expect(firmwareDirs("pcsx2", det({ via: "flatpak" }), linux)).toEqual([
			"/home/u/.var/app/net.pcsx2.PCSX2/config/PCSX2/bios",
		]);
		expect(
			firmwareDirs(
				"pcsx2",
				det({ via: "path", exePath: "/usr/bin/pcsx2-qt" }),
				linux,
			),
		).toEqual(["/usr/bin/bios", "/home/u/.config/PCSX2/bios"]);
		const win = {
			os: "windows" as const,
			home: "C:\\Users\\u",
			documents: "C:\\Users\\u\\Documents",
		};
		expect(
			firmwareDirs(
				"pcsx2",
				det({ via: "file", exePath: "C:\\Emu\\PCSX2\\pcsx2-qt.exe" }),
				win,
			),
		).toEqual(["C:\\Emu\\PCSX2\\bios", "C:\\Users\\u\\Documents\\PCSX2\\bios"]);
		expect(firmwareDirs("retroarch", det({ via: "flatpak" }), linux)?.[0]).toBe(
			"/home/u/.var/app/org.libretro.RetroArch/config/retroarch/system",
		);
		expect(firmwareDirs("rpcs3", undefined, linux)).toBeUndefined();
	});
});

describe("placing firmware", () => {
	const root = fs.mkdtempSync(path.join(os.tmpdir(), "romm-fw-"));
	afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

	const server = (
		files: { id: number; file_name: string; file_size_bytes: number }[],
	) => {
		const asked: string[] = [];
		const client: FirmwareClient = {
			firmware: async () => files,
			download: async (p, dest) => {
				asked.push(p);
				fs.writeFileSync(dest, "BIOS");
			},
		};
		return { asked, client };
	};

	test("fetches only what the folder lacks", async () => {
		const bios = path.join(root, "pcsx2", "bios");
		fs.mkdirSync(bios, { recursive: true });
		fs.writeFileSync(path.join(bios, "scph39001.bin"), "BIOS");
		const s = server([
			{ id: 1, file_name: "scph39001.bin", file_size_bytes: 4 },
			{ id: 2, file_name: "scph70012.bin", file_size_bytes: 4 },
			{ id: 3, file_name: "../evil.bin", file_size_bytes: 4 },
		]);
		const out = await ensureFirmware(s.client, 7, [
			path.join(root, "nope"),
			bios,
		]);
		expect(out).toEqual({
			kind: "placed",
			dir: bios,
			files: ["scph70012.bin"],
		});
		expect(s.asked).toEqual(["/api/firmware/2/content/scph70012.bin"]);
		expect(await ensureFirmware(s.client, 7, [bios])).toEqual({
			kind: "nothing",
			dir: bios,
		});
	});

	test("says when there is no folder, and when it cannot write", async () => {
		const s = server([{ id: 1, file_name: "x.bin", file_size_bytes: 4 }]);
		expect(
			await ensureFirmware(s.client, 7, [path.join(root, "none")]),
		).toEqual({
			kind: "no_folder",
			dirs: [path.join(root, "none")],
		});
		const ro = path.join(root, "ro");
		fs.mkdirSync(ro, { recursive: true });
		fs.chmodSync(ro, 0o555);
		try {
			const out = await ensureFirmware(s.client, 7, [ro]);
			expect(out.kind).toBe(
				process.getuid?.() === 0 ? "placed" : "needs_write",
			);
		} finally {
			fs.chmodSync(ro, 0o755);
		}
	});
});
