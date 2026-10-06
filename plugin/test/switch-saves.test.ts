import { afterAll, describe, expect, test } from "bun:test";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import type { DetectedEmulator } from "../src/domain/emulators.js";
import {
	changedUnits,
	decidePull,
	homesOf,
	type SaveSpec,
	saveSpec,
} from "../src/domain/romm/saves.js";
import {
	edenDirOf,
	edenNaming,
	edenProfiles,
	localUserFor,
	nameOfSave,
	parseSaveName,
	RYUJINX_DEFAULT_USER,
	ryujinxIndex,
	ryujinxNaming,
	ryujinxProfiles,
	userOfBytes,
	userOfEdenDir,
} from "../src/domain/romm/switch-saves.js";

const hex = (s: string) => new Uint8Array(Buffer.from(s, "hex"));
const root = fs.mkdtempSync(path.join(os.tmpdir(), "switch-saves-"));
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

// The profile on a real Eden install: its raw bytes, and the folder Eden made for it.
const EDEN_BYTES = "86a7fbeaba3e65f61b7395221936119d";
const EDEN_USER = "f6653ebaeafba7869d1136192295731b";
const EDEN_DIR = "9D1136192295731BF6653EBAEAFBA786";
const MK8D = "0100152000022000";
const OTHER_USER = "cc724b4a50254082879049f0af8f0362";

/** A `profiles.dat`: 16 header bytes, then eight 200-byte slots. */
const profilesDat = (...ids: string[]): Uint8Array => {
	const b = new Uint8Array(0x10 + 8 * 0xc8);
	ids.forEach((id, i) => {
		b.set(hex(id), 0x10 + i * 0xc8);
	});
	return b;
};

/** One `IMEN` record of Ryujinx's save index. */
const imen = (
	title: string,
	user: string,
	type: number,
	saveId: string,
): Uint8Array => {
	const b = new Uint8Array(12 + 64 + 64);
	const dv = new DataView(b.buffer);
	b.set(Buffer.from("IMEN"));
	dv.setUint32(4, 64, true);
	dv.setUint32(8, 64, true);
	dv.setBigUint64(12, BigInt(`0x${title}`), true);
	dv.setBigUint64(12 + 8, BigInt(`0x${user.slice(0, 16)}`), true);
	dv.setBigUint64(12 + 16, BigInt(`0x${user.slice(16)}`), true);
	b[12 + 0x20] = type;
	dv.setBigUint64(12 + 64, BigInt(`0x${saveId}`), true);
	return b;
};
const indexOf = (...records: Uint8Array[]): Uint8Array => {
	const head = new Uint8Array(12);
	head.set(Buffer.from("IMKV"));
	new DataView(head.buffer).setUint32(8, records.length, true);
	return Uint8Array.from([head, ...records].flatMap((r) => [...r]));
};

const det = (over: Partial<DetectedEmulator>): DetectedEmulator => ({
	id: "eden",
	name: "Eden",
	template: "{exe}",
	supportsArchives: false,
	exeToken: "x",
	via: "path",
	...over,
});

describe("user ids", () => {
	test("Eden's folder is the raw id with its halves swapped, in capitals", () => {
		expect(userOfBytes(hex(EDEN_BYTES))).toBe(EDEN_USER);
		expect(edenDirOf(EDEN_USER)).toBe(EDEN_DIR);
		expect(userOfEdenDir(EDEN_DIR)).toBe(EDEN_USER);
		expect(userOfEdenDir("not-a-user")).toBeUndefined();
	});

	test("profiles come out of both emulators' files", () => {
		expect(edenProfiles(profilesDat(EDEN_BYTES))).toEqual([EDEN_USER]);
		expect(edenProfiles(profilesDat())).toEqual([]);
		const json = JSON.stringify({
			profiles: [
				{ user_id: OTHER_USER },
				{ user_id: RYUJINX_DEFAULT_USER },
				{},
			],
		});
		expect(ryujinxProfiles(new TextEncoder().encode(`\uFEFF${json}`))).toEqual([
			OTHER_USER,
			RYUJINX_DEFAULT_USER,
		]);
		expect(ryujinxProfiles(new TextEncoder().encode("{nope"))).toEqual([]);
	});

	test("a save's name carries its title and its user, or says device", () => {
		expect(nameOfSave(MK8D, OTHER_USER)).toBe(`${MK8D}.account.${OTHER_USER}`);
		expect(nameOfSave(MK8D.toLowerCase(), undefined)).toBe(`${MK8D}.device`);
		expect(parseSaveName(`${MK8D}.account.${OTHER_USER}`)).toEqual({
			title: MK8D,
			user: OTHER_USER,
		});
		expect(parseSaveName(`${MK8D}.device`)).toEqual({ title: MK8D });
		expect(parseSaveName("ULUS10041SAVE00")).toBeUndefined();
	});
});

describe("which local profile takes a server save", () => {
	const def = RYUJINX_DEFAULT_USER;
	test("the profile it names, when this host has it", () => {
		expect(
			localUserFor(OTHER_USER, [def, OTHER_USER], [OTHER_USER, EDEN_USER]),
		).toBe(OTHER_USER);
	});
	test("a host with one profile takes the default user's save, not the other's", () => {
		const siblings = [def, OTHER_USER];
		expect(localUserFor(def, siblings, [EDEN_USER])).toBe(EDEN_USER);
		expect(localUserFor(OTHER_USER, siblings, [EDEN_USER])).toBeUndefined();
	});
	test("a lone save goes to the lone profile", () => {
		expect(localUserFor(OTHER_USER, [OTHER_USER], [EDEN_USER])).toBe(EDEN_USER);
	});
	test("nothing is guessed with two local profiles or a match elsewhere", () => {
		expect(localUserFor(def, [def], [EDEN_USER, OTHER_USER])).toBeUndefined();
		expect(localUserFor(def, [def, EDEN_USER], [EDEN_USER])).toBeUndefined();
		expect(localUserFor(def, [def], [])).toBeUndefined();
	});
	test("two saves, neither the default: none is picked", () => {
		expect(
			localUserFor(OTHER_USER, [OTHER_USER, "1".repeat(32)], [EDEN_USER]),
		).toBeUndefined();
	});
});

describe("Eden's folders", () => {
	const data = path.join(root, "eden-data");
	const dat = path.join(
		data,
		"nand/system/save/8000000000000010/su/avators/profiles.dat",
	);
	fs.mkdirSync(path.dirname(dat), { recursive: true });
	fs.writeFileSync(dat, profilesDat(EDEN_BYTES));
	const naming = edenNaming(data, (p) => {
		try {
			return new Uint8Array(fs.readFileSync(p));
		} catch {
			return undefined;
		}
	});

	test("a profile folder and a title are one account save; zeros are the device's", () => {
		expect(naming.nameOf(`${EDEN_DIR}/${MK8D}`)).toBe(
			`${MK8D}.account.${EDEN_USER}`,
		);
		expect(naming.nameOf(`${"0".repeat(32)}/${MK8D}`)).toBe(`${MK8D}.device`);
		expect(naming.nameOf(EDEN_DIR)).toBeUndefined();
		expect(naming.nameOf(`${EDEN_DIR}/${MK8D}/x`)).toBeUndefined();
		expect(naming.nameOf(`${EDEN_DIR}/notatitle`)).toBeUndefined();
	});

	test("a name goes to this host's profile, or nowhere before Eden has made one", () => {
		const all = [
			`${MK8D}.account.${RYUJINX_DEFAULT_USER}`,
			`${MK8D}.account.${OTHER_USER}`,
		];
		expect(naming.relOf(all[0] ?? "", all)).toBe(`${EDEN_DIR}/${MK8D}`);
		expect(naming.relOf(all[1] ?? "", all)).toBeUndefined();
		expect(naming.relOf(`${MK8D}.device`, [])).toBe(
			`${"0".repeat(32)}/${MK8D}`,
		);
		const fresh = edenNaming(path.join(root, "never-run"), () => undefined);
		expect(fresh.relOf(all[0] ?? "", all)).toBeUndefined();
	});
});

describe("Ryujinx's save index", () => {
	const data = path.join(root, "ryu-data");
	fs.mkdirSync(path.join(data, "bis/system/save/8000000000000000/0"), {
		recursive: true,
	});
	fs.writeFileSync(
		path.join(data, "bis/system/save/8000000000000000/0/imkvdb.arc"),
		indexOf(
			imen(MK8D, RYUJINX_DEFAULT_USER, 1, "0000000000000004"),
			imen(MK8D, OTHER_USER, 1, "0000000000000005"),
			imen("0100000000010000", "0".repeat(32), 3, "0000000000000009"),
			imen("0100000000010000", RYUJINX_DEFAULT_USER, 2, "000000000000000a"),
		),
	);
	fs.mkdirSync(path.join(data, "system"), { recursive: true });
	fs.writeFileSync(
		path.join(data, "system/Profiles.json"),
		JSON.stringify({ profiles: [{ user_id: RYUJINX_DEFAULT_USER }] }),
	);
	const read = (p: string) => {
		try {
			return new Uint8Array(fs.readFileSync(p));
		} catch {
			return undefined;
		}
	};

	test("account and device saves are read; BCAT and the rest are not", () => {
		const bytes = read(
			path.join(data, "bis/system/save/8000000000000000/0/imkvdb.arc"),
		);
		expect(ryujinxIndex(bytes ?? new Uint8Array())).toEqual([
			{
				title: MK8D,
				user: RYUJINX_DEFAULT_USER,
				type: "account",
				saveId: "0000000000000004",
			},
			{
				title: MK8D,
				user: OTHER_USER,
				type: "account",
				saveId: "0000000000000005",
			},
			{
				title: "0100000000010000",
				user: "0".repeat(32),
				type: "device",
				saveId: "0000000000000009",
			},
		]);
		expect(ryujinxIndex(new Uint8Array([1, 2, 3]))).toEqual([]);
	});

	const naming = ryujinxNaming(data, read);
	test("a save id's committed folder is the save", () => {
		expect(naming.nameOf("0000000000000005/0")).toBe(
			`${MK8D}.account.${OTHER_USER}`,
		);
		expect(naming.nameOf("0000000000000009/0")).toBe("0100000000010000.device");
		expect(naming.nameOf("0000000000000005/1")).toBeUndefined();
		expect(naming.nameOf("00000000000000ff/0")).toBeUndefined();
	});
	test("a name finds its save id; a title that never saved here has none", () => {
		const all = [`${MK8D}.account.${RYUJINX_DEFAULT_USER}`];
		expect(naming.relOf(all[0] ?? "", all)).toBe("0000000000000004/0");
		expect(naming.relOf("0100000000010000.device", [])).toBe(
			"0000000000000009/0",
		);
		expect(naming.relOf("0100ABF008968000.device", [])).toBeUndefined();
	});
});

describe("the save spec", () => {
	const linux = {
		os: "linux" as const,
		home: "/home/u",
		readFile: () => undefined,
	};
	const dirs = (emu: string, d: DetectedEmulator | undefined, env = linux) =>
		saveSpec(emu, d, env, "/dl")?.roots.map((r) => r.dir);

	test("Eden: flatpak, per-user, portable and Windows places", () => {
		expect(dirs("eden", det({ via: "flatpak" }))).toEqual([
			"/home/u/.var/app/dev.eden_emu.eden/data/eden/nand/user/save/0000000000000000",
		]);
		expect(dirs("eden", det({ exePath: "/opt/eden/eden" }))).toEqual([
			"/opt/eden/user/nand/user/save/0000000000000000",
			"/home/u/.local/share/eden/nand/user/save/0000000000000000",
		]);
		expect(
			dirs("eden", det({ via: "file", exePath: "C:\\Eden\\eden.exe" }), {
				os: "windows",
				home: "C:\\Users\\u",
				readFile: () => undefined,
			} as never),
		).toEqual([
			"C:\\Eden\\user\\nand\\user\\save\\0000000000000000",
			"C:\\Users\\u\\AppData\\Roaming\\eden\\nand\\user\\save\\0000000000000000",
		]);
	});

	test("Ryujinx: flatpak, per-user and portable places", () => {
		expect(dirs("ryujinx", det({ id: "ryujinx", via: "flatpak" }))).toEqual([
			"/home/u/.var/app/io.github.ryubing.Ryujinx/config/Ryujinx/bis/user/save",
		]);
		// The original Flatpak, gone from Flathub, keeps its own folder.
		expect(
			dirs(
				"ryujinx",
				det({ id: "ryujinx", via: "flatpak", appId: "org.ryujinx.Ryujinx" }),
			),
		).toEqual([
			"/home/u/.var/app/org.ryujinx.Ryujinx/config/Ryujinx/bis/user/save",
		]);
		expect(
			dirs("ryujinx", det({ id: "ryujinx", exePath: "/opt/ryu/Ryujinx" })),
		).toEqual([
			"/opt/ryu/portable/bis/user/save",
			"/home/u/.config/Ryujinx/bis/user/save",
		]);
	});

	test("both replace a save this host never synced", () => {
		expect(saveSpec("eden", undefined, linux, "/dl")?.adopt).toBe(true);
		expect(saveSpec("ryujinx", undefined, linux, "/dl")?.adopt).toBe(true);
		expect(saveSpec("pcsx2", undefined, linux, "/dl")?.adopt).toBeUndefined();
	});
});

describe("units of a Switch session", () => {
	const spec = saveSpec(
		"eden",
		det({ via: "path", exePath: path.join(root, "nowhere/eden") }),
		{ os: "linux", home: path.join(root, "unit-home") },
		"/dl",
	) as SaveSpec;
	const stamp = { size: 1, mtimeMs: 1 };

	test("a changed title folder is one unit under its server name; loose files are not", () => {
		const after = new Map([
			[`0:${EDEN_DIR}/${MK8D}/userdata.dat`, stamp],
			[`0:${EDEN_DIR}/${MK8D}/sub/more.dat`, stamp],
			[`0:${"0".repeat(32)}/0100000000010000/save.dat`, stamp],
			[`0:${EDEN_DIR}/stray.txt`, stamp],
			[`0:not-a-profile/${MK8D}/x`, stamp],
		]);
		expect(
			changedUnits(spec, new Map(), after).units.map((u) => u.fileName),
		).toEqual([
			`${MK8D}.account.${EDEN_USER}.tar`,
			"0100000000010000.device.tar",
		]);
	});

	test("a name with `..` or a stray depth maps to no folder", () => {
		expect(homesOf(spec, "..tar")).toEqual([]);
		expect(homesOf(spec, `${MK8D}.account.zz.tar`)).toEqual([]);
	});
});

describe("the first pull", () => {
	const remote = { hash: "r", id: 1 };
	test("a copy never synced is replaced only where the spec says so", () => {
		expect(decidePull({ local: "l", remote })).toBe("conflict");
		expect(decidePull({ local: "l", remote, adopt: true })).toBe("pull");
	});
	test("once synced, both sides moved is still a conflict", () => {
		const anchor = { hash: "a", remoteId: 1 };
		expect(
			decidePull({
				local: "l",
				remote: { hash: "r", id: 2 },
				anchor,
				adopt: true,
			}),
		).toBe("conflict");
	});
});
