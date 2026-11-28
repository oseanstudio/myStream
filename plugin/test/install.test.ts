import { afterAll, describe, expect, test } from "bun:test";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { type DownloadRow, localFolder } from "@punktfunk/plugin-kit";
import { resolveConfig } from "@rom-manager/contract";
import { Effect, Exit } from "effect";
import type { RommClient } from "../src/domain/romm/client.js";
import { type Rom, trimRom } from "../src/domain/romm/client.js";
import type { Cache } from "../src/services/cache.js";
import { type InstallDeps, makeInstall } from "../src/services/install.js";
import { inFlight } from "../src/services/romm.js";
import { registryWith } from "./registry.js";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "romm-install-"));
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

const disc = (id: number, name: string) => ({
	id,
	file_name: name,
	file_size_bytes: 3,
	full_path: `psx/Game/${name}`,
	category: "game",
});

const romOf = (id: number): Rom =>
	trimRom({
		id,
		name: `Game ${id}`,
		fs_name: "Game",
		fs_name_no_ext: "Game",
		full_path: "psx/Game",
		platform_id: 1,
		platform_slug: "psx",
		platform_fs_slug: "psx",
		files: [disc(id * 10 + 1, "Disc 1.chd"), disc(id * 10 + 2, "Disc 2.chd")],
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

/** A client whose downloads wait for `gate` before writing, so a test can pause mid-way. */
const setup = (
	roms: Rom[],
	opts: {
		gate?: Promise<void>;
		free?: number;
		links?: Cache["links"];
	} = {},
) => {
	const rows: DownloadRow[] = [];
	let synced = 0;
	const cache: Cache = {
		romm: { "romm.lan": { at: 1, base: "https://romm.lan", roms } },
		...(opts.links ? { links: opts.links } : {}),
	};
	const deps: InstallDeps = {
		config,
		cache: { get: Effect.succeed(cache), update: () => Effect.void },
		reporter: { set: (r) => void rows.push(r) },
		resync: () => {
			synced++;
		},
		folderOf: () => ({
			...localFolder(),
			free: () => Effect.succeed(opts.free),
		}),
		registry: Effect.succeed(registryWith()),
		client: () =>
			({
				romDetail: async () => {
					throw new Error("no detail");
				},
				download: async (
					_p: string,
					dest: string,
					o: { signal?: AbortSignal; onBytes?: (n: number) => void } = {},
				) => {
					o.onBytes?.(1);
					if (opts.gate) {
						await Promise.race([
							opts.gate,
							new Promise((_, reject) =>
								o.signal?.addEventListener("abort", () =>
									reject(new Error("aborted")),
								),
							),
						]);
					}
					fs.mkdirSync(path.dirname(dest), { recursive: true });
					fs.writeFileSync(`${dest}.part`, "ab");
					fs.renameSync(`${dest}.part`, dest);
					fs.writeFileSync(dest, "abc");
					o.onBytes?.(3);
				},
			}) as unknown as RommClient,
	};
	return { install: makeInstall(deps), rows, synced: () => synced };
};

const ask = (id: number) => ({
	app: `custom:${id}`,
	externalId: `romm/romm.lan/${id}`,
});
const dirOf = (id: number) => path.join(root, "psx", String(id));
const settle = () =>
	Promise.all([...inFlight.values()].map((j) => j.done.catch(() => {})));

describe("installing a RomM title", () => {
	test("downloads with progress, then says done and syncs", async () => {
		const s = setup([romOf(1)]);
		await Effect.runPromise(s.install.start(ask(1)));
		await settle();
		expect(fs.existsSync(path.join(dirOf(1), "Disc 2.chd"))).toBe(true);
		const last = s.rows.at(-1);
		expect(last?.state).toBe("done");
		expect(last?.doneBytes).toBe(6);
		expect(last?.totalBytes).toBe(6);
		expect(s.rows.some((r) => r.phase === "File 2 of 2")).toBe(true);
		expect(s.synced()).toBe(1);
	});

	test("a complete title answers done at once", async () => {
		const s = setup([romOf(1)]);
		await Effect.runPromise(s.install.start(ask(1)));
		expect(s.rows).toEqual([
			{
				externalId: "romm/romm.lan/1",
				state: "done",
				doneBytes: 6,
				totalBytes: 6,
			},
		]);
	});

	test("refuses before the first byte when the folder is too small", async () => {
		const s = setup([romOf(2)], { free: 2 });
		const exit = await Effect.runPromiseExit(s.install.start(ask(2)));
		expect(Exit.isFailure(exit)).toBe(true);
		expect(String(exit)).toContain("Not enough space");
		expect(s.rows).toEqual([]);
	});

	test("a title that isn't ours is NotMyTitle", async () => {
		const s = setup([romOf(3)]);
		const exit = await Effect.runPromiseExit(
			s.install.start({ app: "custom:x", externalId: "psx/Local.chd" }),
		);
		expect(String(exit)).toContain("NotMyTitle");
	});

	test("a pause keeps the partial files, a cancel removes the title's folder", async () => {
		let open = () => {};
		const gate = new Promise<void>((r) => {
			open = r;
		});
		const s = setup([romOf(4), romOf(5)], { gate });
		await Effect.runPromise(s.install.start(ask(4)));
		await Effect.runPromise(s.install.pause(ask(4)));
		await settle();
		expect(s.rows.at(-1)?.state).toBe("paused");
		expect(fs.existsSync(dirOf(4))).toBe(true);

		await Effect.runPromise(s.install.start(ask(5)));
		await Effect.runPromise(s.install.cancel(ask(5)));
		expect(s.rows.at(-1)?.state).toBe("cancelled");
		expect(fs.existsSync(dirOf(5))).toBe(false);
		open();
	});

	test("uninstall removes only the title's own folder, never a linked copy", async () => {
		const s = setup([romOf(6)]);
		await Effect.runPromise(s.install.start(ask(6)));
		await settle();
		fs.writeFileSync(path.join(root, "psx", "keep.txt"), "x");
		await Effect.runPromise(s.install.uninstall(ask(6)));
		expect(fs.existsSync(dirOf(6))).toBe(false);
		expect(fs.existsSync(path.join(root, "psx", "keep.txt"))).toBe(true);

		const linked = setup([romOf(7)], {
			links: {
				"psx/Game 7.chd": { remote: "romm/romm.lan/7", dir: "/games/psx" },
			},
		});
		const exit = await Effect.runPromiseExit(linked.install.uninstall(ask(7)));
		expect(String(exit)).toContain("own folder");
	});
});
