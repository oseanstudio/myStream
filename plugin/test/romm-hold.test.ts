import { afterAll, describe, expect, test } from "bun:test";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { resolveConfig } from "@rom-manager/contract";
import { Effect } from "effect";
import { type Rom, trimRom } from "../src/domain/romm/client.js";
import type { Cache } from "../src/services/cache.js";
import { externalIdOfApp, hostIdsOf, rommHold } from "../src/services/romm.js";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "romm-hold-"));
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

const disc = (id: number, name: string) => ({
	id,
	file_name: name,
	file_size_bytes: 3,
	full_path: `psx/Game/${name}`,
	category: "game",
});

const game: Rom = trimRom({
	id: 5,
	name: "Game",
	fs_name: "Game",
	fs_name_no_ext: "Game",
	full_path: "psx/Game",
	platform_id: 1,
	platform_slug: "psx",
	platform_fs_slug: "psx",
	files: [disc(11, "Disc 1.chd"), disc(12, "Disc 2.chd")],
});

const config = Effect.succeed(
	resolveConfig({
		sources: [
			{
				kind: "romm",
				url: "https://romm.lan",
				token: "rmm_x",
				downloadFolder: root,
			},
		],
	}),
);

const cacheWith = (roms: Rom[], hostIds?: Record<string, string>) => {
	const value: Cache = {
		romm: { "romm.lan": { at: 1, base: "https://romm.lan", roms } },
		...(hostIds ? { hostIds } : {}),
	};
	return { get: Effect.succeed(value), update: () => Effect.void };
};

const fakeClient = (asked: string[], detail?: Rom) => () => ({
	romDetail: async (id: number) => {
		asked.push(`detail ${id}`);
		if (!detail) throw new Error("no detail");
		return detail;
	},
	download: async (p: string, dest: string) => {
		asked.push(p);
		fs.mkdirSync(path.dirname(dest), { recursive: true });
		fs.writeFileSync(dest, "abc");
	},
});

const run = (app: string, deps: Parameters<typeof rommHold>[1]) =>
	Effect.runPromise(rommHold(app, deps));

describe("the launch hold", () => {
	test("reads our external id out of the host's game id", () => {
		expect(externalIdOfApp("rom-manager:romm/romm.lan/5")).toBe(
			"romm/romm.lan/5",
		);
		expect(externalIdOfApp("romm/romm.lan/5")).toBe("romm/romm.lan/5");
		expect(
			externalIdOfApp("rom-manager:snes/Chrono Trigger.sfc"),
		).toBeUndefined();
		expect(externalIdOfApp("steam:570")).toBeUndefined();
		expect(externalIdOfApp(null)).toBeUndefined();
	});

	test("the host's own id resolves through what the last reconcile echoed", () => {
		const ids = hostIdsOf([
			{ id: "8718e33f247d", external_id: "romm/romm.lan/5" },
			{ id: "aaaa", external_id: "snes/Chrono Trigger.sfc" },
			{ id: "bbbb" },
		]);
		expect(ids).toEqual({ "custom:8718e33f247d": "romm/romm.lan/5" });
		expect(externalIdOfApp("custom:8718e33f247d", ids)).toBe("romm/romm.lan/5");
		expect(externalIdOfApp("custom:aaaa", ids)).toBeUndefined();
		expect(externalIdOfApp("custom:8718e33f247d")).toBeUndefined();
	});

	test("another plugin's launch is not ours: nothing happens", async () => {
		const asked: string[] = [];
		await run("steam:570", {
			config,
			cache: cacheWith([game]),
			client: fakeClient(asked),
		});
		expect(asked).toEqual([]);
	});

	test("fetches only what is missing, by file id, then writes the playlist", async () => {
		const dir = path.join(root, "psx", "5");
		fs.mkdirSync(dir, { recursive: true });
		fs.writeFileSync(path.join(dir, "Disc 1.chd"), "abc");
		const asked: string[] = [];
		await run("rom-manager:romm/romm.lan/5", {
			config,
			cache: cacheWith([game]),
			client: fakeClient(asked),
		});
		expect(asked).toEqual(["/api/roms/12/files/content/Disc%202.chd"]);
		expect(fs.readFileSync(path.join(dir, "Game.m3u"), "utf8")).toBe(
			"Disc 1.chd\nDisc 2.chd\n",
		);
	});

	test("a complete title plays without the server", async () => {
		const asked: string[] = [];
		await run("rom-manager:romm/romm.lan/5", {
			config,
			cache: cacheWith([game]),
			client: fakeClient(asked),
		});
		expect(asked).toEqual([]);
	});

	test("a title the cache lacks is asked for; a server no longer configured is refused", async () => {
		const asked: string[] = [];
		await run("rom-manager:romm/romm.lan/6", {
			config,
			cache: cacheWith([]),
			client: fakeClient(asked, { ...game, id: 6 }),
		});
		expect(asked[0]).toBe("detail 6");
		await expect(
			run("rom-manager:romm/other.lan/6", {
				config,
				cache: cacheWith([]),
				client: fakeClient([]),
			}),
		).rejects.toThrow("no longer configured");
	});

	test("a launch the host names by its own id downloads the title", async () => {
		fs.rmSync(path.join(root, "psx", "5"), { recursive: true, force: true });
		const asked: string[] = [];
		await run("custom:8718e33f247d", {
			config,
			cache: cacheWith([game], { "custom:8718e33f247d": "romm/romm.lan/5" }),
			client: fakeClient(asked),
		});
		expect(asked.length).toBeGreaterThan(0);
	});
});
