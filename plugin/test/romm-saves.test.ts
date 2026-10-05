import { afterAll, describe, expect, test } from "bun:test";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import type { DetectedEmulator } from "../src/domain/emulators.js";
import {
	changedUnits,
	contentHash,
	decidePull,
	decidePush,
	fileNameOf,
	homesOf,
	realWalk,
	relOf,
	type SaveSpec,
	saveSpec,
	snapshot,
	tarFolder,
	untar,
	type Walk,
} from "../src/domain/romm/saves.js";

const det = (over: Partial<DetectedEmulator>): DetectedEmulator => ({
	id: "pcsx2",
	name: "PCSX2",
	template: "{exe} -- {rom}",
	supportsArchives: false,
	exeToken: "x",
	via: "path",
	...over,
});

describe("save roots", () => {
	test("follow how the emulator was found", () => {
		const linux = { os: "linux" as const, home: "/home/u" };
		expect(
			saveSpec("pcsx2", det({ via: "flatpak" }), linux, "/dl")?.roots.map(
				(r) => r.dir,
			),
		).toEqual(["/home/u/.var/app/net.pcsx2.PCSX2/config/PCSX2/memcards"]);
		expect(
			saveSpec(
				"pcsx2",
				det({ via: "path", exePath: "/usr/bin/pcsx2-qt" }),
				linux,
				"/dl",
			)?.roots.map((r) => r.dir),
		).toEqual(["/usr/bin/memcards", "/home/u/.config/PCSX2/memcards"]);
		const win = {
			os: "windows" as const,
			home: "C:\\Users\\u",
			documents: "C:\\Users\\u\\Documents",
		};
		expect(
			saveSpec(
				"pcsx2",
				det({ via: "file", exePath: "C:\\Emu\\PCSX2\\pcsx2-qt.exe" }),
				win,
				"D:\\dl",
			)?.roots.map((r) => r.dir),
		).toEqual([
			"C:\\Emu\\PCSX2\\memcards",
			"C:\\Users\\u\\Documents\\PCSX2\\memcards",
		]);
		expect(saveSpec("mgba", undefined, linux, "/dl/gba/7")?.roots).toEqual([
			{ dir: "/dl/gba/7", shape: "files" },
		]);
		expect(
			saveSpec("ppsspp", det({ via: "flatpak" }), linux, "/dl")?.roots[0]
				?.shape,
		).toBe("folders");
		expect(saveSpec("flycast", undefined, linux, "/dl")).toBeUndefined();
	});

	test("file names round-trip a path, and a folder is a tar", () => {
		expect(fileNameOf("USA/Card A/GALE01.gci", "file")).toBe(
			"USA__Card A__GALE01.gci",
		);
		expect(relOf("USA__Card A__GALE01.gci")).toEqual({
			rel: "USA/Card A/GALE01.gci",
			kind: "file",
		});
		expect(fileNameOf("ULUS10041SAVE00", "folder")).toBe("ULUS10041SAVE00.tar");
		expect(relOf("ULUS10041SAVE00.tar")).toEqual({
			rel: "ULUS10041SAVE00",
			kind: "folder",
		});
	});
});

describe("what a session changed", () => {
	const spec: SaveSpec = {
		roots: [
			{ dir: "/mc", shape: "files" },
			{ dir: "/sd", shape: "folders" },
		],
		shared: [/^Mcd00\d\.ps2$/i],
	};
	const walkOf = (files: Record<string, [string, number, number][]>): Walk => ({
		list: (dir) =>
			(files[dir] ?? []).map(([rel, size, mtimeMs]) => ({
				rel,
				size,
				mtimeMs,
			})),
	});

	test("new and changed files become units; shared cards and noise are reported, not synced", () => {
		const before = snapshot(
			spec,
			walkOf({
				"/mc": [
					["Mcd001.ps2", 8, 1],
					["SLUS-20946.ps2", 8, 1],
					["SLUS-99999.ps2", 8, 1],
				],
				"/sd": [
					["ULUS10041SAVE00/DATA.BIN", 4, 1],
					["ULUS10041SAVE00/PARAM.SFO", 4, 1],
				],
			}),
		);
		const after = snapshot(
			spec,
			walkOf({
				"/mc": [
					["Mcd001.ps2", 8, 2],
					["SLUS-20946.ps2", 9, 2],
					["SLUS-99999.ps2", 8, 1],
					["shot.png", 3, 2],
				],
				"/sd": [
					["ULUS10041SAVE00/DATA.BIN", 5, 2],
					["ULUS10041SAVE00/PARAM.SFO", 4, 1],
					["ULUS10041SAVE01/DATA.BIN", 5, 2],
					["loose.txt", 1, 2],
				],
			}),
		);
		const { units, sharedTouched } = changedUnits(spec, before, after);
		expect(sharedTouched).toEqual(["Mcd001.ps2"]);
		expect(units.map((u) => [u.kind, u.rel, u.fileName])).toEqual([
			["file", "SLUS-20946.ps2", "SLUS-20946.ps2"],
			["folder", "ULUS10041SAVE00", "ULUS10041SAVE00.tar"],
			["folder", "ULUS10041SAVE01", "ULUS10041SAVE01.tar"],
		]);
	});

	test("nothing changed, nothing to do", () => {
		const w = walkOf({ "/mc": [["SLUS-20946.ps2", 8, 1]] });
		expect(
			changedUnits(spec, snapshot(spec, w), snapshot(spec, w)).units,
		).toEqual([]);
	});
});

describe("a second root of one shape", () => {
	const at = "/home/u/.var/app/org.DolphinEmu.dolphin-emu/data/dolphin-emu";
	const spec = saveSpec(
		"dolphin",
		det({ id: "dolphin", via: "flatpak" }),
		{ os: "linux", home: "/home/u" },
		"/dl",
	) as SaveSpec;

	test("Dolphin watches both Wii title classes, the channel one under a lead", () => {
		expect(spec.roots.map((r) => [r.dir.slice(at.length), r.under])).toEqual([
			["/GC", undefined],
			["/Wii/title/00010000", undefined],
			["/Wii/title/00010004", "00010004"],
		]);
	});

	test("a name with the lead belongs to that root, any other to the rest", () => {
		const homes = (name: string) =>
			homesOf(spec, name).map((h) => `${h.root.dir.slice(at.length)}/${h.rel}`);
		expect(homes("00010004__524d4350.tar")).toEqual([
			"/Wii/title/00010004/524d4350",
		]);
		expect(homes("52535050.tar")).toEqual(["/Wii/title/00010000/52535050"]);
		expect(homes("EUR__Card A__x.gci")).toEqual(["/GC/EUR/Card A/x.gci"]);
	});

	test("a save changed there goes up under the lead", () => {
		const stamp = { size: 1, mtimeMs: 1 };
		const after = new Map([
			["1:52535050/data/save.bin", stamp],
			["2:524d4350/data/rksys.dat", stamp],
		]);
		expect(
			changedUnits(spec, new Map(), after).units.map((u) => u.fileName),
		).toEqual(["52535050.tar", "00010004__524d4350.tar"]);
	});
});

describe("Xenia saves: a save per profile and title", () => {
	const linux = { os: "linux" as const, home: "/home/u" };
	const xenia = det({
		id: "xenia-canary",
		via: "path",
		exePath: "/opt/x/xenia",
	});
	const spec = saveSpec("xenia-canary", xenia, linux, "/dl") as SaveSpec;
	const stamp = { size: 1, mtimeMs: 1 };

	test("watches the portable content folder, then the per-user one", () => {
		expect(spec.roots.map((r) => r.dir)).toEqual([
			"/opt/x/content",
			"/home/u/.local/share/Xenia/content",
		]);
		const win = saveSpec(
			"xenia-canary",
			det({ id: "xenia-canary", via: "file", exePath: "C:\\xenia\\xenia.exe" }),
			{
				os: "windows",
				home: "C:\\Users\\u",
				documents: "C:\\Users\\u\\Documents",
			},
			"D:\\dl",
		);
		expect(win?.roots.map((r) => r.dir)).toEqual([
			"C:\\xenia\\content",
			"C:\\Users\\u\\Documents\\Xenia\\content",
		]);
	});

	test("a session's save, its header and the profile are one unit each; DLC and updates are not", () => {
		const after = new Map(
			[
				"B13EBABEBABEBABE/4D5309C9/00000001/ForzaProfile/ForzaProfile",
				"B13EBABEBABEBABE/4D5309C9/Headers/00000001/ForzaProfile.header",
				"B13EBABEBABEBABE/FFFE07D1/00010000/B13EBABEBABEBABE/4D5309C9.gpd",
				"0000000000000000/4D530910/00000001/ghosts/ghost_2_0/time_ghost",
				"0000000000000000/4D5309C9/00000002/dlc/pack.bin",
				"0000000000000000/4D5309C9/000B0000/update.bin",
				"B13EBABEBABEBABE/stray.txt",
			].map((rel) => [`0:${rel}`, stamp] as const),
		);
		expect(
			changedUnits(spec, new Map(), after).units.map((u) => u.fileName),
		).toEqual([
			"B13EBABEBABEBABE__4D5309C9.tar",
			"B13EBABEBABEBABE__FFFE07D1.tar",
			"0000000000000000__4D530910.tar",
		]);
	});

	test("a name maps to a profile and title folder; anything else is refused", () => {
		const homes = (name: string) =>
			homesOf(spec, name).map((h) => `${h.root.dir}/${h.rel}`);
		expect(homes("B13EBABEBABEBABE__4D5309C9.tar")).toEqual([
			"/opt/x/content/B13EBABEBABEBABE/4D5309C9",
			"/home/u/.local/share/Xenia/content/B13EBABEBABEBABE/4D5309C9",
		]);
		expect(homes("4D5309C9.tar")).toEqual([]);
		expect(homes("A__B__C.tar")).toEqual([]);
		expect(homes("..__4D5309C9.tar")).toEqual([]);
		// A `..` name is refused for every emulator, not only Xenia.
		const ppsspp = saveSpec("ppsspp", undefined, linux, "/dl") as SaveSpec;
		expect(homesOf(ppsspp, "...tar")).toEqual([]);
	});

	test("a tar of a title folder holds the save only", () => {
		const dir = fs.mkdtempSync(path.join(os.tmpdir(), "romm-xenia-"));
		try {
			const title = path.join(dir, "4D5309C9");
			fs.mkdirSync(path.join(title, "00000001", "ForzaProfile"), {
				recursive: true,
			});
			fs.mkdirSync(path.join(title, "Headers", "00000001"), {
				recursive: true,
			});
			fs.mkdirSync(path.join(title, "00000002"), { recursive: true });
			fs.writeFileSync(
				path.join(title, "00000001", "ForzaProfile", "ForzaProfile"),
				"save",
			);
			fs.writeFileSync(
				path.join(title, "Headers", "00000001", "ForzaProfile.header"),
				"hdr",
			);
			fs.writeFileSync(path.join(title, "00000002", "dlc.bin"), "dlc");
			const keep = spec.roots[0]?.keep;
			const out = path.join(dir, "out");
			expect(untar(tarFolder(title, realWalk, keep), out).sort()).toEqual([
				"00000001/ForzaProfile/ForzaProfile",
				"Headers/00000001/ForzaProfile.header",
			]);
		} finally {
			fs.rmSync(dir, { recursive: true, force: true });
		}
	});
});

describe("tar", () => {
	const root = fs.mkdtempSync(path.join(os.tmpdir(), "romm-tar-"));
	afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

	test("a folder round-trips byte for byte, and cannot escape on the way back", () => {
		const src = path.join(root, "ULUS10041SAVE00");
		fs.mkdirSync(path.join(src, "sub"), { recursive: true });
		fs.writeFileSync(path.join(src, "DATA.BIN"), Buffer.alloc(1000, 7));
		fs.writeFileSync(path.join(src, "sub", "PARAM.SFO"), "sfo");
		const bytes = tarFolder(src, realWalk);
		expect(bytes.length % 512).toBe(0);
		const dest = path.join(root, "out");
		expect(untar(bytes, dest).sort()).toEqual(["DATA.BIN", "sub/PARAM.SFO"]);
		expect(
			fs
				.readFileSync(path.join(dest, "DATA.BIN"))
				.equals(Buffer.alloc(1000, 7)),
		).toBe(true);
		expect(fs.readFileSync(path.join(dest, "sub", "PARAM.SFO"), "utf8")).toBe(
			"sfo",
		);
		expect(contentHash(bytes)).toBe(contentHash(tarFolder(src, realWalk)));

		const evil = new Uint8Array(bytes);
		new TextEncoder().encodeInto("../../x", evil.subarray(0, 100));
		expect(() => untar(evil, path.join(root, "evil"))).toThrow("escapes");
	});
});

describe("the three-way call", () => {
	const anchor = { hash: "a", remoteId: 1 };
	test("before a launch", () => {
		expect(decidePull({ local: undefined, remote: { hash: "b", id: 1 } })).toBe(
			"pull",
		);
		expect(decidePull({ local: "a", remote: undefined })).toBe("nothing");
		expect(decidePull({ local: "a", remote: { hash: "a", id: 1 } })).toBe(
			"nothing",
		);
		expect(
			decidePull({ local: "a", remote: { hash: "b", id: 1 }, anchor }),
		).toBe("pull");
		expect(
			decidePull({ local: "c", remote: { hash: "b", id: 1 }, anchor }),
		).toBe("conflict");
		expect(
			decidePull({ local: "c", remote: { hash: "a", id: 1 }, anchor }),
		).toBe("nothing");
		// A web upload has no hash: a new row counts as moved.
		expect(
			decidePull({ local: "a", remote: { hash: null, id: 2 }, anchor }),
		).toBe("pull");
		expect(
			decidePull({ local: "c", remote: { hash: null, id: 2 }, anchor }),
		).toBe("conflict");
		expect(decidePull({ local: "c", remote: { hash: "b", id: 1 } })).toBe(
			"conflict",
		);
	});
	test("after a session", () => {
		expect(decidePush({ local: "b", remote: undefined })).toBe("push");
		expect(decidePush({ local: "b", remote: { hash: "b", id: 1 } })).toBe(
			"nothing",
		);
		expect(
			decidePush({ local: "b", remote: { hash: "a", id: 1 }, anchor }),
		).toBe("push");
		expect(
			decidePush({ local: "b", remote: { hash: "c", id: 1 }, anchor }),
		).toBe("conflict");
		expect(
			decidePush({ local: "b", remote: { hash: "a", id: 2 }, anchor }),
		).toBe("conflict");
		expect(decidePush({ local: "b", remote: { hash: "a", id: 1 } })).toBe(
			"conflict",
		);
	});
});
