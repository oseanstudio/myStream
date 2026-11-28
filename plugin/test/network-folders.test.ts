// A folder the host opens for the plugin (a share on a Windows host) behaves as one on the
// plugin's own disk: the same titles, its last listing kept while it can't be read, downloads
// through the host, and a notice when the host refuses or can't reach a folder.
import { afterAll, describe, expect, test } from "bun:test";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { type DownloadRow, localFolder } from "@punktfunk/plugin-kit";
import { type Config, resolveConfig } from "@rom-manager/contract";
import { Effect } from "effect";
import { makeClient, type Rom, trimRom } from "../src/domain/romm/client.js";
import { platformOfFolder } from "../src/domain/romm/library.js";
import type { RomCandidate } from "../src/domain/scanner.js";
import { folderNotices } from "../src/services/api.js";
import type { Cache } from "../src/services/cache.js";
import {
	hostReadable,
	listFolders,
	type ScanDeps,
} from "../src/services/folders.js";
import { makeInstall } from "../src/services/install.js";
import { stageBios } from "../src/services/local.js";
import { inFlight, scanRomm } from "../src/services/romm.js";
import { memFolder } from "./mem-folder.js";
import { registryWith } from "./registry.js";

const reg = registryWith();
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "pf-net-")));
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

const scan = (config: Config, deps: Partial<ScanDeps>) =>
	Effect.runPromise(
		listFolders(config, reg, {
			folderOf: () => localFolder(),
			outcomeOf: () => undefined,
			platformOf: platformOfFolder(reg, []),
			last: {},
			texts: new Map(),
			...deps,
		}),
	);

const byRel = (cs: ReadonlyArray<RomCandidate>) =>
	[...cs].sort((a, b) => a.relPath.localeCompare(b.relPath));

/** Every file under `dir` as `{ absolute path: contents }`. */
const filesOf = (dir: string): Record<string, string> =>
	Object.fromEntries(
		(fs.readdirSync(dir, { recursive: true }) as string[])
			.map((rel) => path.join(dir, rel))
			.filter((p) => fs.statSync(p).isFile())
			.map((p) => [p, fs.readFileSync(p, "utf8")]),
	);

describe("a network root", () => {
	test("scans to the same titles as the same tree on disk, a playlist folding its discs", async () => {
		const lib = path.join(tmp, "roms");
		const put = (rel: string, text = "") => {
			fs.mkdirSync(path.dirname(path.join(lib, rel)), { recursive: true });
			fs.writeFileSync(path.join(lib, rel), text);
		};
		put("psx/FF7.m3u", "FF7 (Disc 1).cue\nFF7 (Disc 2).cue\n");
		put("psx/FF7 (Disc 1).cue", 'FILE "FF7 (Disc 1).bin" BINARY');
		put("psx/FF7 (Disc 1).bin");
		put("psx/FF7 (Disc 2).cue", 'FILE "FF7 (Disc 2).bin" BINARY');
		put("psx/FF7 (Disc 2).bin");
		put("psx/Crash.chd");
		put("psx/sub/Spyro.cue", 'FILE "Spyro.bin" BINARY');
		put("psx/sub/Spyro.bin");
		put("snes/Zelda.sfc");
		const config = resolveConfig({ roots: [{ dir: lib }] });

		const disk = await scan(config, {});
		const net = memFolder(filesOf(lib));
		const shared = await scan(config, { folderOf: () => net.folder });

		expect(byRel(shared.candidates)).toEqual(byRel(disk.candidates));
		expect(byRel(shared.candidates).map((c) => c.relPath)).toEqual([
			"Crash.chd",
			"FF7.m3u",
			"sub/Spyro.cue",
			"Zelda.sfc",
		]);
		// One listing for the library, one per platform folder; only playlists and sheets are read.
		expect(net.state.calls.filter((c) => c.startsWith("tree ")).sort()).toEqual(
			[
				`tree ${lib}`,
				`tree ${path.join(lib, "psx")}`,
				`tree ${path.join(lib, "snes")}`,
			],
		);
		expect(net.state.calls.filter((c) => c.startsWith("read ")).length).toBe(4);

		// The library itself silent: each platform folder keeps its titles, nothing more is asked.
		net.state.down = "offline";
		net.state.calls.length = 0;
		const kept = await scan(config, {
			folderOf: () => net.folder,
			last: shared.listings,
		});
		expect(byRel(kept.candidates)).toEqual(byRel(shared.candidates));
		expect(kept.unread).toEqual({ [lib]: "offline" });
		expect(net.state.calls).toEqual([`tree ${lib}`]);
	});

	test("that can't be reached keeps its last listing and says so; an empty one lists nothing", async () => {
		const dir = "/net/roms/snes";
		const config = resolveConfig({ roots: [{ dir, platform: "snes" }] });
		const net = memFolder({ [`${dir}/Zelda.sfc`]: "" });
		const folderOf = () => net.folder;
		const first = await scan(config, { folderOf });
		expect(first.candidates.map((c) => c.relPath)).toEqual(["Zelda.sfc"]);

		net.state.down = "offline";
		const second = await scan(config, { folderOf, last: first.listings });
		expect(second.candidates).toEqual(first.candidates);
		expect(second.unread).toEqual({ [dir]: "offline" });
		const [notice] = folderNotices(config, {}, second.unread);
		expect(notice?.text).toContain(dir);
		expect(notice?.text).toContain("the share didn't answer");

		// Nobody signed in: the host answered `unreachable` and nothing is asked of it.
		net.state.calls.length = 0;
		const signedOut = await scan(config, {
			folderOf,
			outcomeOf: () => "unreachable",
			last: first.listings,
		});
		expect(signedOut.candidates).toEqual(first.candidates);
		expect(signedOut.unread).toEqual({ [dir]: "signed_out" });
		expect(net.state.calls).toEqual([]);

		const empty = memFolder({});
		await Effect.runPromise(empty.folder.mkdir(dir));
		const none = await scan(config, {
			folderOf: () => empty.folder,
			last: first.listings,
		});
		expect(none.candidates).toEqual([]);
		expect(none.unread).toEqual({});
	});
});

describe("folder notices", () => {
	test("a refused folder the operator named says why; a default folder says nothing", () => {
		const named = resolveConfig({ roots: [{ dir: "/mnt/share" }] });
		const notices = folderNotices(
			named,
			{
				"/mnt/share": "refused:broad_root",
				"/mnt/other": "refused:grant_limit",
			},
			{},
		);
		expect(notices).toHaveLength(1);
		expect(notices[0]?.text).toContain("whole drive or share");
		expect(notices[0]?.target).toBe("source:folder:0");

		// No root configured: the scan tried the common library folders on its own.
		expect(
			folderNotices(
				resolveConfig({}),
				{ "/home/u/ROMs": "refused:not_directory" },
				{ "/home/u/Emulation/roms": "unreadable" },
			),
		).toEqual([]);
	});
});

const answer =
	(body: (range: string) => Response) =>
	async (_url: string, init: RequestInit) =>
		body((init.headers as Record<string, string>).range ?? "");

describe("a network download folder", () => {
	test("a download lands through a .part, and resumes from one", async () => {
		const net = memFolder({ "/net/dl/psx/9/Disc.chd.part": "FI" });
		const client = makeClient(
			"https://romm.lan",
			"rmm_x",
			answer((range) =>
				range === "bytes=2-"
					? new Response("LE", { status: 206 })
					: new Response("FILE"),
			),
		);
		await client.download("/x", "/net/dl/psx/7/Game.cue", {
			folder: net.folder,
		});
		await client.download("/x", "/net/dl/psx/9/Disc.chd", {
			folder: net.folder,
		});
		expect(net.data.get("/net/dl/psx/7/Game.cue")?.toString()).toBe("FILE");
		expect(net.data.get("/net/dl/psx/9/Disc.chd")?.toString()).toBe("FILE");
		expect([...net.data.keys()].some((k) => k.endsWith(".part"))).toBe(false);
		expect(net.state.calls).toContain(
			"rename /net/dl/psx/7/Game.cue.part /net/dl/psx/7/Game.cue",
		);
	});

	test("an install fills the title's folder and an uninstall removes it", async () => {
		const disc = (id: number, name: string) => ({
			id,
			file_name: name,
			file_size_bytes: 3,
			full_path: `psx/Game/${name}`,
			category: "game",
		});
		const rom = trimRom({
			id: 1,
			name: "Game",
			fs_name: "Game",
			fs_name_no_ext: "Game",
			full_path: "psx/Game",
			platform_id: 1,
			platform_slug: "psx",
			platform_fs_slug: "psx",
			files: [disc(11, "Disc 1.chd"), disc(12, "Disc 2.chd")],
		});
		const net = memFolder();
		const rows: DownloadRow[] = [];
		const cache: Cache = {
			romm: { "romm.lan": { at: 1, base: "https://romm.lan", roms: [rom] } },
		};
		const install = makeInstall({
			config: Effect.succeed(
				resolveConfig({
					sources: [
						{
							kind: "romm",
							url: "https://romm.lan",
							token: "rmm_x",
							downloadFolder: "/net/dl",
						},
					],
				}),
			),
			cache: { get: Effect.succeed(cache), update: () => Effect.void },
			reporter: { set: (r) => void rows.push(r) },
			resync: () => {},
			registry: Effect.succeed(reg),
			client: (b, t) =>
				makeClient(
					b,
					t,
					answer(() => new Response("abc")),
				),
			folderOf: () => net.folder,
		});
		const ask = { app: "custom:1", externalId: "romm/romm.lan/1" };
		await Effect.runPromise(install.start(ask));
		await Promise.all([...inFlight.values()].map((j) => j.done));
		expect(rows.at(-1)?.state).toBe("done");
		expect(net.data.get("/net/dl/psx/1/Disc 2.chd")?.toString()).toBe("abc");
		expect(net.data.get("/net/dl/psx/1/Game.m3u")?.toString()).toBe(
			"Disc 1.chd\nDisc 2.chd\n",
		);

		await Effect.runPromise(install.uninstall(ask));
		expect([...net.data.keys()]).toEqual([]);
	});
});

describe("a RomM server with its library on a network folder", () => {
	test("a title there is linked as installed; a downloaded one is installed, the rest are not", async () => {
		const rom = (id: number, fsName: string, extra: object = {}) =>
			trimRom({
				id,
				fs_name: fsName,
				fs_size_bytes: 3,
				platform_id: 1,
				platform_slug: "psp",
				platform_fs_slug: "psp",
				has_simple_single_file: true,
				...extra,
			});
		const roms: Rom[] = [
			rom(1, "Gran Turismo (Europe)", { has_simple_single_file: false }),
			rom(2, "Ridge Racer 2.iso"),
			rom(3, "Lumines.iso"),
		];
		const net = memFolder({
			"/net/games/roms/psp/Gran Turismo (Europe)/Gran Turismo (Europe).iso": "",
			"/net/dl/psp/2/Ridge Racer 2.iso": "abc",
		});
		const config = resolveConfig({
			sources: [
				{
					kind: "romm",
					url: "https://romm.lan",
					token: "t",
					libraryFolder: "/net/games/roms",
					downloadFolder: "/net/dl",
				},
			],
		});
		const folderOf = () => net.folder;
		const local = await scan(config, { folderOf });
		let stored: Cache = {};
		const cache = {
			get: Effect.sync(() => stored),
			update: (f: (c: Cache) => Cache) =>
				Effect.sync(() => {
					stored = f(stored);
				}),
		};
		const server = async (url: string) =>
			url.endsWith("/api/platforms")
				? Response.json([{ id: 1, slug: "psp", fs_slug: "psp" }])
				: url.includes("/api/roms?")
					? Response.json({ items: roms, total: roms.length })
					: url.includes("/api/heartbeat")
						? Response.json({})
						: new Response("no", { status: 404 });
		const remote = await Effect.runPromise(
			scanRomm(
				config,
				cache,
				reg,
				server as typeof fetch,
				local.candidates,
				folderOf,
			),
		);
		expect(remote.local.map((c) => c.linked?.externalId)).toEqual([
			"romm/romm.lan/1",
		]);
		expect(
			remote.candidates.map((c) => [
				c.remote?.externalId,
				c.remote?.install?.state,
			]),
		).toEqual([
			["romm/romm.lan/2", "installed"],
			["romm/romm.lan/3", "missing"],
		]);
	});
});

test("firmware and add-ons on a network library are copied into the plugin's state", async () => {
	const update = "/net/games/roms/wiiu/Game/update/code/app.rpx";
	const net = memFolder({
		"/net/games/roms/bios/psx/scph5501.bin": "bios",
		"/net/games/roms/bios/snes/other.bin": "x",
		[update]: "upd",
	});
	const state = path.join(tmp, "state");
	const config = resolveConfig({ roots: [{ dir: "/net/games/roms" }] });
	const n = await Effect.runPromise(
		stageBios(config, reg, "psx", state, () => net.folder),
	);
	expect(n).toBe(1);
	expect(
		fs.readFileSync(path.join(state, "firmware/psx/scph5501.bin"), "utf8"),
	).toBe("bios");

	const files = await Effect.runPromise(
		hostReadable({ update: [update] }, () => net.folder, state),
	);
	expect(files.update).toEqual([path.join(state, "net", update)]);
	expect(fs.readFileSync(path.join(state, "net", update), "utf8")).toBe("upd");
});
