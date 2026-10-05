import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { resolveConfig } from "@rom-manager/contract";
import { Effect } from "effect";
import type { DetectedEmulator } from "../src/domain/emulators.js";
import { type Rom, type RommSave, trimRom } from "../src/domain/romm/client.js";
import { contentHash, tarFolder } from "../src/domain/romm/saves.js";
import type { Cache } from "../src/services/cache.js";
import {
	_armedForTests,
	pullAndArm,
	pushAfterExit,
} from "../src/services/saves.js";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "romm-sync-"));
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

const home = path.join(root, "home");
const memcards = path.join(home, ".config", "PCSX2", "memcards");
const externalId = "romm/romm.lan/7";

const rom: Rom = trimRom({
	id: 7,
	name: "Okami",
	fs_name: "Okami (USA).iso",
	platform_id: 1,
	platform_slug: "ps2",
	platform_fs_slug: "ps2",
});

const pcsx2: DetectedEmulator = {
	id: "pcsx2",
	name: "PCSX2",
	template: "{exe} -- {rom}",
	supportsArchives: false,
	exeToken: "x",
	via: "path",
	exePath: "/usr/bin/pcsx2-qt",
};

const config = Effect.succeed(resolveConfig({}));

/** A cache whose writes are visible to later reads within the test. */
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

/** A server with rows and bytes, recording uploads. */
const server = (rows: RommSave[], bytes: Record<string, string>) => {
	const uploads: string[] = [];
	return {
		uploads,
		client: {
			saves: async () => rows,
			bytes: async (p: string) => new TextEncoder().encode(bytes[p] ?? ""),
			uploadSave: async (
				romId: number,
				emulator: string,
				fileName: string,
				data: Uint8Array,
				hash: string,
			) => {
				uploads.push(
					`new ${romId} ${emulator} ${fileName} ${new TextDecoder().decode(data)} ${hash}`,
				);
				return { id: 100, rom_id: romId, file_name: fileName } as RommSave;
			},
			updateSave: async (
				id: number,
				fileName: string,
				data: Uint8Array,
				hash: string,
			) => {
				uploads.push(
					`put ${id} ${fileName} ${new TextDecoder().decode(data)} ${hash}`,
				);
				return { id, rom_id: 7, file_name: fileName } as RommSave;
			},
		},
	};
};

const row = (over: Partial<RommSave>): RommSave => ({
	id: 1,
	rom_id: 7,
	file_name: "SLUS-20946.ps2",
	emulator: "pcsx2",
	content_hash: contentHash(new TextEncoder().encode("server")),
	download_path: "/api/raw/assets/1",
	...over,
});

const deps = (cache: ReturnType<typeof memCache>) => ({
	config,
	cache,
	detect: Effect.succeed([pcsx2]),
	env: { os: "linux" as const, home },
});

beforeEach(() => {
	fs.rmSync(memcards, { recursive: true, force: true });
	fs.mkdirSync(memcards, { recursive: true });
	_armedForTests.clear();
});

describe("before a launch", () => {
	test("a save only the server has is restored and anchored", async () => {
		const cache = memCache();
		const s = server([row({})], { "/api/raw/assets/1": "server" });
		await Effect.runPromise(
			pullAndArm(
				{ externalId, rom, layoutDir: "/dl", client: s.client },
				deps(cache),
			),
		);
		expect(fs.readFileSync(path.join(memcards, "SLUS-20946.ps2"), "utf8")).toBe(
			"server",
		);
		expect(
			cache.current().saveSync?.[externalId]?.["SLUS-20946.ps2"],
		).toMatchObject({
			hash: contentHash(new TextEncoder().encode("server")),
			remoteId: 1,
		});
		expect(_armedForTests.has(externalId)).toBe(true);
	});

	test("a newer server copy replaces an unchanged local one, with a backup; a conflict is left alone", async () => {
		const local = path.join(memcards, "SLUS-20946.ps2");
		fs.writeFileSync(local, "old");
		const anchor = {
			hash: contentHash(new TextEncoder().encode("old")),
			remoteId: 1,
			at: "t",
		};
		const cache = memCache({
			saveSync: { [externalId]: { "SLUS-20946.ps2": anchor } },
		});
		const s = server([row({ id: 2 })], { "/api/raw/assets/1": "server" });
		await Effect.runPromise(
			pullAndArm(
				{ externalId, rom, layoutDir: "/dl", client: s.client },
				deps(cache),
			),
		);
		expect(fs.readFileSync(local, "utf8")).toBe("server");
		expect(
			fs
				.readdirSync(memcards)
				.some((f) => f.startsWith("SLUS-20946.ps2.") && f.endsWith(".bak")),
		).toBe(true);

		fs.writeFileSync(local, "mine");
		const cache2 = memCache({
			saveSync: { [externalId]: { "SLUS-20946.ps2": anchor } },
		});
		const s2 = server(
			[
				row({
					id: 3,
					content_hash: contentHash(new TextEncoder().encode("theirs")),
				}),
			],
			{},
		);
		await Effect.runPromise(
			pullAndArm(
				{ externalId, rom, layoutDir: "/dl", client: s2.client },
				deps(cache2),
			),
		);
		expect(fs.readFileSync(local, "utf8")).toBe("mine");
	});

	test("a folder the host has not shared takes no save; it is asked for and waits", async () => {
		fs.rmSync(path.join(memcards, "SLUS-20946.ps2"), { force: true });
		const cache = memCache();
		const s = server([row({})], { "/api/raw/assets/1": "server" });
		const asked: string[] = [];
		const shared = { value: false };
		const run = () =>
			Effect.runPromise(
				pullAndArm(
					{ externalId, rom, layoutDir: "/dl", client: s.client },
					{
						...deps(cache),
						requestWrite: (dir: string) =>
							Effect.sync(() => {
								asked.push(dir);
								return shared.value;
							}),
					},
				),
			);
		await run();
		expect(asked).toEqual([memcards]);
		expect(fs.existsSync(path.join(memcards, "SLUS-20946.ps2"))).toBe(false);
		expect(cache.current().saveSync?.[externalId]).toBeUndefined();
		shared.value = true;
		await run();
		expect(fs.readFileSync(path.join(memcards, "SLUS-20946.ps2"), "utf8")).toBe(
			"server",
		);
	});

	test("a Wii save of a channel game lands in its own title class", async () => {
		const src = path.join(root, "mkw");
		fs.mkdirSync(path.join(src, "data"), { recursive: true });
		fs.writeFileSync(path.join(src, "data", "rksys.dat"), "ghosts");
		const tar = tarFolder(src);
		const wii = trimRom({
			...rom,
			id: 9,
			platform_slug: "wii",
			platform_fs_slug: "wii",
		});
		const saved = row({
			id: 5,
			rom_id: 9,
			file_name: "00010004__524d4350.tar",
			emulator: "dolphin",
			content_hash: contentHash(tar),
		});
		const dolphin: DetectedEmulator = {
			...pcsx2,
			id: "dolphin",
			via: "flatpak",
			exePath: undefined,
		};
		await Effect.runPromise(
			pullAndArm(
				{
					externalId: "romm/romm.lan/9",
					rom: wii,
					layoutDir: "/dl",
					client: { ...server([saved], {}).client, bytes: async () => tar },
				},
				{ ...deps(memCache()), detect: Effect.succeed([dolphin]) },
			),
		);
		const title = path.join(
			home,
			".var/app/org.DolphinEmu.dolphin-emu/data/dolphin-emu/Wii/title",
		);
		expect(
			fs.readFileSync(
				path.join(title, "00010004", "524d4350", "data", "rksys.dat"),
				"utf8",
			),
		).toBe("ghosts");
		expect(fs.existsSync(path.join(title, "00010000"))).toBe(false);
	});

	test("an emulator without save sync arms nothing", async () => {
		const cache = memCache();
		const s = server([], {});
		const dc = trimRom({ ...rom, platform_slug: "dc", platform_fs_slug: "dc" });
		await Effect.runPromise(
			pullAndArm(
				{ externalId, rom: dc, layoutDir: "/dl", client: s.client },
				deps(cache),
			),
		);
		expect(_armedForTests.has(externalId)).toBe(false);
	});
});

describe("after a session", () => {
	test("what changed goes up; the shared card stays; the anchor moves", async () => {
		const cache = memCache();
		const s = server([], {});
		fs.writeFileSync(path.join(memcards, "Mcd001.ps2"), "shared");
		await Effect.runPromise(
			pullAndArm(
				{ externalId, rom, layoutDir: "/dl", client: s.client },
				deps(cache),
			),
		);
		// The session writes a per-game card and touches the shared one.
		await new Promise((r) => setTimeout(r, 5));
		fs.writeFileSync(path.join(memcards, "SLUS-20946.ps2"), "played");
		fs.writeFileSync(path.join(memcards, "Mcd001.ps2"), "shared2");
		await Effect.runPromise(pushAfterExit(externalId, { cache }));
		const hash = contentHash(new TextEncoder().encode("played"));
		expect(s.uploads).toEqual([`new 7 pcsx2 SLUS-20946.ps2 played ${hash}`]);
		expect(
			cache.current().saveSync?.[externalId]?.["SLUS-20946.ps2"],
		).toMatchObject({ hash, remoteId: 100 });
		expect(_armedForTests.has(externalId)).toBe(false);
	});

	test("a server that moved meanwhile is not overwritten", async () => {
		const local = path.join(memcards, "SLUS-20946.ps2");
		fs.writeFileSync(local, "old");
		const anchor = {
			hash: contentHash(new TextEncoder().encode("old")),
			remoteId: 1,
			at: "t",
		};
		const cache = memCache({
			saveSync: { [externalId]: { "SLUS-20946.ps2": anchor } },
		});
		const rows: RommSave[] = [row({ id: 1, content_hash: anchor.hash })];
		const s = server(rows, {});
		await Effect.runPromise(
			pullAndArm(
				{ externalId, rom, layoutDir: "/dl", client: s.client },
				deps(cache),
			),
		);
		await new Promise((r) => setTimeout(r, 5));
		fs.writeFileSync(local, "played");
		rows[0] = row({
			id: 1,
			content_hash: contentHash(new TextEncoder().encode("elsewhere")),
		});
		await Effect.runPromise(pushAfterExit(externalId, { cache }));
		expect(s.uploads).toEqual([]);
		expect(fs.readFileSync(local, "utf8")).toBe("played");
	});
});

describe("Xenia: a profile and its saves on a host that has neither", () => {
	const content = path.join(home, ".local", "share", "Xenia", "content");
	const xuid = "B13EBABEBABEBABE";
	const xbox = trimRom({
		id: 346,
		name: "Forza Horizon",
		fs_name: "Forza Horizon (Europe).iso",
		platform_id: 9,
		platform_slug: "xbox360",
		platform_fs_slug: "xbox360",
	});
	const xeniaId = "romm/romm.lan/346";
	const xenia: DetectedEmulator = {
		...pcsx2,
		id: "xenia-canary",
		name: "Xenia Canary",
		exePath: path.join(root, "opt", "xenia"),
	};
	const xdeps = (cache: ReturnType<typeof memCache>) => ({
		...deps(cache),
		detect: Effect.succeed([xenia]),
	});
	const put = (rel: string, text: string) => {
		const at = path.join(content, ...rel.split("/"));
		fs.mkdirSync(path.dirname(at), { recursive: true });
		fs.writeFileSync(at, text);
	};

	test("restored from the server, DLC beside it kept; the session's changes go back up", async () => {
		fs.rmSync(content, { recursive: true, force: true });
		// What the server holds: the title's save and the profile, packed on another host.
		const pack = (rel: string, files: Record<string, string>) => {
			const dir = fs.mkdtempSync(path.join(root, "pack-"));
			for (const [f, text] of Object.entries(files)) {
				fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
				fs.writeFileSync(path.join(dir, f), text);
			}
			return [rel, tarFolder(dir)] as const;
		};
		const [saveName, saveTar] = pack(`${xuid}__4D5309C9.tar`, {
			"00000001/ForzaProfile/ForzaProfile": "level 40",
			"Headers/00000001/ForzaProfile.header": "hdr",
		});
		const [profName, profTar] = pack(`${xuid}__FFFE07D1.tar`, {
			[`00010000/${xuid}/Account`]: "gamertag",
		});
		const rows = [
			row({
				id: 11,
				rom_id: 346,
				file_name: saveName,
				emulator: "xenia-canary",
				download_path: "/save",
				content_hash: contentHash(saveTar),
			}),
			row({
				id: 12,
				rom_id: 346,
				file_name: profName,
				emulator: "xenia-canary",
				download_path: "/profile",
				content_hash: contentHash(profTar),
			}),
		];
		// A DLC pack already sits in the title folder, and the old save is about to be replaced.
		put(`${xuid}/4D5309C9/00000002/dlc/pack.bin`, "dlc");
		put(`${xuid}/4D5309C9/00000001/ForzaProfile/ForzaProfile`, "level 1");
		const titleDir = path.join(content, xuid, "4D5309C9");
		const keep = /^(00000001|Headers\/00000001|00010000)\//;
		// The last sync agreed on the local copy, so the server's newer one replaces it.
		const cache = memCache({
			saveSync: {
				[xeniaId]: {
					[saveName]: {
						hash: contentHash(tarFolder(titleDir, undefined, keep)),
						remoteId: 10,
						at: "t",
					},
				},
			},
		});
		const s = server(rows, {});
		const client = {
			...s.client,
			bytes: async (p: string) => (p === "/save" ? saveTar : profTar),
		};
		await Effect.runPromise(
			pullAndArm(
				{ externalId: xeniaId, rom: xbox, layoutDir: "/dl", client },
				xdeps(cache),
			),
		);
		const title = path.join(content, xuid, "4D5309C9");
		expect(
			fs.readFileSync(
				path.join(title, "00000001/ForzaProfile/ForzaProfile"),
				"utf8",
			),
		).toBe("level 40");
		expect(
			fs.readFileSync(
				path.join(title, "Headers/00000001/ForzaProfile.header"),
				"utf8",
			),
		).toBe("hdr");
		expect(
			fs.readFileSync(
				path.join(content, xuid, "FFFE07D1", "00010000", xuid, "Account"),
				"utf8",
			),
		).toBe("gamertag");
		expect(
			fs.readFileSync(path.join(title, "00000002/dlc/pack.bin"), "utf8"),
		).toBe("dlc");
		// The backup of the replaced save carries the save, not the DLC.
		const bak = fs
			.readdirSync(path.join(content, xuid))
			.find((n) => n.endsWith(".bak"));
		expect(bak).toBeDefined();
		const kept = path.join(content, xuid, bak ?? "");
		expect(
			fs.readFileSync(
				path.join(kept, "00000001/ForzaProfile/ForzaProfile"),
				"utf8",
			),
		).toBe("level 1");
		expect(fs.existsSync(path.join(kept, "00000002"))).toBe(false);

		// The session plays: the save and the profile's gamer-card file change.
		await new Promise((r) => setTimeout(r, 5));
		put(
			`${xuid}/4D5309C9/00000001/ForzaProfile/ForzaProfile`,
			"level 41, new car",
		);
		put(`${xuid}/FFFE07D1/00010000/${xuid}/4D5309C9.gpd`, "achievement");
		put(`${xuid}/4D5309C9/00000002/dlc/pack.bin`, "dlc, touched");
		await Effect.runPromise(pushAfterExit(xeniaId, { cache }));
		expect(
			s.uploads.map((u) => u.split(" ").slice(0, 3).join(" ")).sort(),
		).toEqual([`put 11 ${saveName}`, `put 12 ${profName}`]);
		const sent = s.uploads.join("\n");
		expect(sent).toContain("level 41, new car");
		expect(sent).not.toContain("dlc, touched");
	});
});
