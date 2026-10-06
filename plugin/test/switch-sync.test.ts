import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { resolveConfig } from "@rom-manager/contract";
import { Effect } from "effect";
import type { DetectedEmulator } from "../src/domain/emulators.js";
import { type Rom, type RommSave, trimRom } from "../src/domain/romm/client.js";
import { contentHash, tarFolder } from "../src/domain/romm/saves.js";
import { RYUJINX_DEFAULT_USER } from "../src/domain/romm/switch-saves.js";
import type { Cache } from "../src/services/cache.js";
import {
	_armedForTests,
	pullAndArm,
	pushAfterExit,
} from "../src/services/saves.js";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "switch-sync-"));
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

const home = path.join(root, "home");
const MK8D = "0100152000022000";
const OTHER_USER = "cc724b4a50254082879049f0af8f0362";
const EDEN_BYTES = "86a7fbeaba3e65f61b7395221936119d";
const EDEN_DIR = "9D1136192295731BF6653EBAEAFBA786";
const externalId = "romm/romm.lan/232";

const rom: Rom = trimRom({
	id: 232,
	name: "Mario Kart 8 Deluxe",
	fs_name: "Mario Kart 8 Deluxe",
	platform_id: 5,
	platform_slug: "switch",
	platform_fs_slug: "switch",
});

const emu = (id: string, name: string): DetectedEmulator => ({
	id,
	name,
	template: "{exe}",
	supportsArchives: false,
	exeToken: "flatpak run x",
	via: "flatpak",
});
const eden = emu("eden", "Eden");
const ryujinx = emu("ryujinx", "Ryujinx");

const edenData = path.join(home, ".var/app/dev.eden_emu.eden/data/eden");
const edenSaves = path.join(edenData, "nand/user/save/0000000000000000");
const ryuData = path.join(
	home,
	".var/app/io.github.ryubing.Ryujinx/config/Ryujinx",
);

const put = (file: string, text: string) => {
	fs.mkdirSync(path.dirname(file), { recursive: true });
	fs.writeFileSync(file, text);
};
const read = (file: string) => fs.readFileSync(file, "utf8");

const memCache = (initial: Cache = {}) => {
	let value = initial;
	return {
		get: Effect.sync(() => value),
		update: (f: (c: Cache) => Cache) =>
			Effect.sync(() => {
				value = f(value);
			}),
		current: () => value,
	};
};

/** A save folder as the server would hold it: its tar. */
const packed = (files: Record<string, string>): Uint8Array => {
	const dir = fs.mkdtempSync(path.join(root, "pack-"));
	for (const [f, text] of Object.entries(files)) put(path.join(dir, f), text);
	return tarFolder(dir);
};

const server = (rows: RommSave[], bytes: Record<string, Uint8Array>) => {
	const uploads: string[] = [];
	return {
		uploads,
		client: {
			saves: async () => rows,
			bytes: async (p: string) => bytes[p] ?? new Uint8Array(),
			uploadSave: async (romId: number, emulator: string, name: string) => {
				uploads.push(`new ${romId} ${emulator} ${name}`);
				return { id: 100, rom_id: romId, file_name: name } as RommSave;
			},
			updateSave: async (id: number, name: string) => {
				uploads.push(`put ${id} ${name}`);
				return { id, rom_id: 232, file_name: name } as RommSave;
			},
		},
	};
};

const row = (
	id: number,
	name: string,
	tar: Uint8Array,
	emulator = "eden",
): RommSave => ({
	id,
	rom_id: 232,
	file_name: name,
	emulator,
	content_hash: contentHash(tar),
	download_path: `/save/${id}`,
});

const run = (
	detected: DetectedEmulator,
	cache: ReturnType<typeof memCache>,
	client: ReturnType<typeof server>["client"],
	emulator: string,
) =>
	pullAndArm(
		{ externalId, rom, layoutDir: "/dl", client },
		{
			config: Effect.succeed(
				resolveConfig({ gameOverrides: { [externalId]: { emulator } } }),
			),
			cache,
			detect: Effect.succeed([detected]),
			env: { os: "linux", home },
		},
	);

beforeEach(() => {
	fs.rmSync(home, { recursive: true, force: true });
	_armedForTests.clear();
});

describe("Eden on a host whose profile has never synced", () => {
	const setup = () => {
		const dat = new Uint8Array(0x10 + 8 * 0xc8);
		dat.set(Buffer.from(EDEN_BYTES, "hex"), 0x10);
		const profiles = path.join(
			edenData,
			"nand/system/save/8000000000000010/su/avators/profiles.dat",
		);
		fs.mkdirSync(path.dirname(profiles), { recursive: true });
		fs.writeFileSync(profiles, dat);
		// Eden wrote this save the first time MK8D started, before any sync.
		put(path.join(edenSaves, EDEN_DIR, MK8D, "userdata.dat"), "fresh");
		const first = packed({ "userdata.dat": "level 40", "sub/x.dat": "x" });
		const second = packed({ "userdata.dat": "someone else" });
		const names = [
			`${MK8D}.account.${RYUJINX_DEFAULT_USER}.tar`,
			`${MK8D}.account.${OTHER_USER}.tar`,
		];
		const rows = [
			row(11, names[0] ?? "", first),
			row(12, names[1] ?? "", second),
		];
		return { first, second, rows, names };
	};

	test("the default user's save replaces the fresh one, which is kept; the other's waits", async () => {
		const { first, second, rows, names } = setup();
		const s = server(rows, { "/save/11": first, "/save/12": second });
		const cache = memCache();
		await Effect.runPromise(run(eden, cache, s.client, "eden"));
		const title = path.join(edenSaves, EDEN_DIR, MK8D);
		expect(read(path.join(title, "userdata.dat"))).toBe("level 40");
		expect(read(path.join(title, "sub/x.dat"))).toBe("x");
		const bak = fs
			.readdirSync(path.join(edenSaves, EDEN_DIR))
			.find((n) => n.endsWith(".bak"));
		expect(
			read(path.join(edenSaves, EDEN_DIR, bak ?? "", "userdata.dat")),
		).toBe("fresh");
		// Only one profile's save went in, and only that row is anchored.
		expect(Object.keys(cache.current().saveSync?.[externalId] ?? {})).toEqual([
			names[0] ?? "",
		]);
		expect(fs.readdirSync(edenSaves)).toEqual([EDEN_DIR]);
	});

	test("what the session changes goes up to the row it took over, not a new one", async () => {
		const { first, second, rows, names } = setup();
		const s = server(rows, { "/save/11": first, "/save/12": second });
		const cache = memCache();
		await Effect.runPromise(run(eden, cache, s.client, "eden"));
		await new Promise((r) => setTimeout(r, 5));
		put(path.join(edenSaves, EDEN_DIR, MK8D, "userdata.dat"), "level 41");
		await Effect.runPromise(pushAfterExit(externalId, { cache }));
		expect(s.uploads).toEqual([`put 11 ${names[0]}`]);
	});

	test("an Eden that has never run has no profile to restore into", async () => {
		fs.rmSync(edenData, { recursive: true, force: true });
		const first = packed({ "userdata.dat": "level 40" });
		const s = server(
			[row(11, `${MK8D}.account.${RYUJINX_DEFAULT_USER}.tar`, first)],
			{ "/save/11": first },
		);
		await Effect.runPromise(run(eden, memCache(), s.client, "eden"));
		expect(fs.existsSync(edenSaves)).toBe(false);
		expect(_armedForTests.has(externalId)).toBe(true);
	});

	test("a device save goes to the all-zero folder", async () => {
		const tar = packed({ "device.dat": "d" });
		const s = server([row(13, `${MK8D}.device.tar`, tar)], { "/save/13": tar });
		await Effect.runPromise(run(eden, memCache(), s.client, "eden"));
		expect(read(path.join(edenSaves, "0".repeat(32), MK8D, "device.dat"))).toBe(
			"d",
		);
	});
});

describe("Ryujinx", () => {
	const imen = (title: string, user: string, type: number, saveId: string) => {
		const b = new Uint8Array(12 + 128);
		const dv = new DataView(b.buffer);
		b.set(Buffer.from("IMEN"));
		dv.setUint32(4, 64, true);
		dv.setUint32(8, 64, true);
		dv.setBigUint64(12, BigInt(`0x${title}`), true);
		dv.setBigUint64(20, BigInt(`0x${user.slice(0, 16)}`), true);
		dv.setBigUint64(28, BigInt(`0x${user.slice(16)}`), true);
		b[12 + 0x20] = type;
		dv.setBigUint64(12 + 64, BigInt(`0x${saveId}`), true);
		return b;
	};
	const writeIndex = (...records: Uint8Array[]) => {
		const head = new Uint8Array(12);
		head.set(Buffer.from("IMKV"));
		new DataView(head.buffer).setUint32(8, records.length, true);
		const file = path.join(
			ryuData,
			"bis/system/save/8000000000000000/0/imkvdb.arc",
		);
		fs.mkdirSync(path.dirname(file), { recursive: true });
		fs.writeFileSync(
			file,
			Uint8Array.from([head, ...records].flatMap((r) => [...r])),
		);
		put(
			path.join(ryuData, "system/Profiles.json"),
			JSON.stringify({ profiles: [{ user_id: RYUJINX_DEFAULT_USER }] }),
		);
	};

	test("a save lands in the committed folder of the save id the index names", async () => {
		writeIndex(imen(MK8D, RYUJINX_DEFAULT_USER, 1, "0000000000000004"));
		const save = path.join(ryuData, "bis/user/save/0000000000000004");
		put(path.join(save, "0/old.dat"), "old");
		put(path.join(save, "1/old.dat"), "working");
		put(path.join(save, "ExtraData0"), "meta");
		const tar = packed({ "progress.dat": "level 40" });
		const s = server(
			[row(11, `${MK8D}.account.${RYUJINX_DEFAULT_USER}.tar`, tar, "ryujinx")],
			{ "/save/11": tar },
		);
		await Effect.runPromise(run(ryujinx, memCache(), s.client, "ryujinx"));
		expect(read(path.join(save, "0/progress.dat"))).toBe("level 40");
		expect(fs.existsSync(path.join(save, "0/old.dat"))).toBe(false);
		// The working copy matches, as after a commit; the save's metadata is not touched.
		expect(read(path.join(save, "1/progress.dat"))).toBe("level 40");
		expect(fs.existsSync(path.join(save, "1/old.dat"))).toBe(false);
		expect(read(path.join(save, "ExtraData0"))).toBe("meta");
	});

	test("a title that has not saved here yet is not written to; the launch goes on", async () => {
		writeIndex();
		const tar = packed({ "progress.dat": "level 40" });
		const s = server(
			[row(11, `${MK8D}.account.${RYUJINX_DEFAULT_USER}.tar`, tar, "ryujinx")],
			{ "/save/11": tar },
		);
		await Effect.runPromise(run(ryujinx, memCache(), s.client, "ryujinx"));
		expect(fs.existsSync(path.join(ryuData, "bis/user"))).toBe(false);
		expect(_armedForTests.has(externalId)).toBe(true);
	});

	test("after the first session the new save goes up, once the server has none", async () => {
		writeIndex();
		const cache = memCache();
		const s = server([], {});
		await Effect.runPromise(run(ryujinx, cache, s.client, "ryujinx"));
		await new Promise((r) => setTimeout(r, 5));
		// The game starts, and Ryujinx records its save.
		writeIndex(imen(MK8D, RYUJINX_DEFAULT_USER, 1, "0000000000000001"));
		put(
			path.join(ryuData, "bis/user/save/0000000000000001/0/progress.dat"),
			"level 1",
		);
		await Effect.runPromise(pushAfterExit(externalId, { cache }));
		expect(s.uploads).toEqual([
			`new 232 ryujinx ${MK8D}.account.${RYUJINX_DEFAULT_USER}.tar`,
		]);
	});
});
