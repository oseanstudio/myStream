// One entry per game from a RomM server: which version is listed, and what becomes of the ones
// this host already has.
import { describe, expect, test } from "bun:test";
import { resolveConfig } from "@rom-manager/contract";
import { Effect } from "effect";
import { trimRom } from "../src/domain/romm/client.js";
import { listedOnly } from "../src/domain/romm/library.js";
import type { RomCandidate } from "../src/domain/scanner.js";
import type { Cache } from "../src/services/cache.js";
import { scanRomm } from "../src/services/romm.js";
import { memFolder } from "./mem-folder.js";
import { registryWith } from "./registry.js";

/** Mario (USA) is the main version of three; Homebrew has no match, so no siblings. */
const NAMES: Record<number, string> = {
	1: "Mario (Europe)",
	2: "Mario (USA)",
	3: "Mario (Japan)",
	4: "Homebrew",
};
const MARIO = [1, 2, 3];
const rom = (id: number) => ({
	id,
	fs_name: `${NAMES[id]}.sfc`,
	fs_name_no_ext: NAMES[id],
	fs_size_bytes: 3,
	platform_id: 1,
	platform_slug: "snes",
	platform_fs_slug: "snes",
	updated_at: "2026-01-01T00:00:00+00:00",
	has_simple_single_file: true,
	sibling_roms: MARIO.includes(id)
		? MARIO.filter((x) => x !== id).map((x) => ({
				id: x,
				name: "Mario",
				fs_name_no_tags: "Mario",
				fs_name_no_ext: NAMES[x],
				is_main_sibling: x === 2,
				sort_comparator: "mario",
			}))
		: [],
});

const source = (extra: object = {}) => ({
	kind: "romm" as const,
	url: "https://romm.lan",
	token: "rmm_x",
	downloadFolder: "/dl",
	...extra,
});

const server = (extra: object = {}, groups = true) => {
	const calls: URL[] = [];
	let cache: Cache = {};
	const folder = memFolder();
	const fetchImpl = async (input: string) => {
		const url = new URL(input);
		calls.push(url);
		if (url.pathname === "/api/platforms")
			return Response.json([{ id: 1, slug: "snes", fs_slug: "snes" }]);
		if (url.pathname === "/api/roms") {
			const one = groups && url.searchParams.get("group_by_meta_id") === "true";
			const items = (one ? [2, 4] : [1, 2, 3, 4]).map(rom);
			return Response.json({ items, total: items.length });
		}
		const id = /^\/api\/roms\/(\d+)$/.exec(url.pathname)?.[1];
		return id
			? Response.json(rom(Number(id)))
			: new Response("no", { status: 404 });
	};
	return {
		calls,
		folder,
		remember: (ids: number[]) => {
			const roms = ids.map((id) => trimRom(rom(id)));
			cache = {
				romm: { "romm.lan": { at: 1, base: "https://romm.lan", roms } },
			};
		},
		scan: (local: RomCandidate[] = []) =>
			Effect.runPromise(
				scanRomm(
					resolveConfig({ sources: [source(extra)] }),
					{
						get: Effect.sync(() => cache),
						update: (f) =>
							Effect.sync(() => {
								cache = f(cache);
							}),
					},
					registryWith("retroarch"),
					fetchImpl,
					local,
					() => folder.folder,
				),
			),
	};
};

const local = (rootDir: string, name: string): RomCandidate => ({
	platform: "snes",
	rootDir,
	absPath: `${rootDir}/${name}.sfc`,
	relPath: `${name}.sfc`,
	ext: ".sfc",
	stem: name,
	isArchive: false,
	isFolder: false,
	gameDir: rootDir,
});

type Scan = Awaited<ReturnType<ReturnType<typeof server>["scan"]>>;
const listed = (s: Scan) =>
	s.candidates.map((c) => [c.remote?.externalId, c.remote?.install?.state]);

describe("one entry per game", () => {
	test("is the main version; a ROM without a match is its own entry", async () => {
		const s = server();
		expect(listed(await s.scan())).toEqual([
			["romm/romm.lan/2", "missing"],
			["romm/romm.lan/4", "missing"],
		]);
		const asked = s.calls.find((c) => c.pathname === "/api/roms");
		expect(asked?.searchParams.get("group_by_meta_id")).toBe("true");
	});

	test("the switch lists every version, asked as before", async () => {
		const s = server({ allVersions: true });
		expect(listed(await s.scan()).map(([id]) => id)).toEqual([
			"romm/romm.lan/1",
			"romm/romm.lan/2",
			"romm/romm.lan/3",
			"romm/romm.lan/4",
		]);
		const asked = s.calls.find((c) => c.pathname === "/api/roms");
		expect(asked?.searchParams.has("group_by_meta_id")).toBe(false);
	});

	test("a server that doesn't group lists every version once", async () => {
		const s = server({}, false);
		// Mario (Europe) is in the host's own folder: only that version is taken for it.
		const out = await s.scan([local("/roms", NAMES[1] as string)]);
		expect(listed(out).map(([id]) => id)).toEqual([
			"romm/romm.lan/2",
			"romm/romm.lan/3",
			"romm/romm.lan/4",
		]);
	});

	test("a config from before these choices reads as off, with the whole library", () => {
		const config = resolveConfig({ sources: [source()] });
		expect(config.sources[0]).toEqual({
			...source(),
			enabled: true,
			saves: true,
			allVersions: false,
			collections: [],
		});
	});
});

describe("a version this host has", () => {
	test("in its own folder plays from there under its own id, the main one not beside it", async () => {
		const out = await server().scan([local("/roms", NAMES[1] as string)]);
		expect(out.local[0]?.linked).toEqual({ externalId: "romm/romm.lan/1" });
		expect(listed(out).map(([id]) => id)).toEqual(["romm/romm.lan/4"]);
	});

	test("in the server's library folder only one version stays, the main one when it is there", async () => {
		const lib = "/mnt/romm/snes";
		const root = [{ dir: lib, platform: "snes", listed: true }];
		const all = MARIO.map((id) => local(lib, NAMES[id] as string));
		const out = await server().scan(all);
		expect(listedOnly(out.local, root).map((c) => c.stem)).toEqual([
			"Mario (USA)",
		]);
		const without = await server().scan(all.filter((c) => c !== all[1]));
		expect(listedOnly(without.local, root).map((c) => c.stem)).toEqual([
			"Mario (Europe)",
		]);
	});

	test("downloaded stays until it is removed; the main one is offered after that", async () => {
		const s = server();
		s.remember([1, 2, 3, 4]);
		const file = "/dl/snes/1/Mario (Europe).sfc";
		await Effect.runPromise(s.folder.folder.writeFile(file, "ROM"));
		const kept = [
			["romm/romm.lan/1", "installed"],
			["romm/romm.lan/4", "missing"],
		];
		expect(listed(await s.scan())).toEqual(kept);
		// The share is away: what is downloaded there can't be told, and stays listed.
		s.folder.state.down = "offline";
		expect(listed(await s.scan()).map(([id]) => id)).toEqual([
			"romm/romm.lan/1",
			"romm/romm.lan/4",
		]);
		s.folder.state.down = undefined;
		// A lost cache asks RomM for the version's record.
		s.remember([]);
		expect(listed(await s.scan())).toEqual(kept);
		await Effect.runPromise(s.folder.folder.rm("/dl/snes/1"));
		expect(listed(await s.scan()).map(([id]) => id)).toEqual([
			"romm/romm.lan/2",
			"romm/romm.lan/4",
		]);
	});

	test("downloaded beside the main one, both stay", async () => {
		const s = server();
		for (const id of [2, 3]) {
			await Effect.runPromise(
				s.folder.folder.writeFile(`/dl/snes/${id}/${NAMES[id]}.sfc`, "ROM"),
			);
		}
		expect(listed(await s.scan())).toEqual([
			["romm/romm.lan/2", "installed"],
			["romm/romm.lan/3", "installed"],
			["romm/romm.lan/4", "missing"],
		]);
	});
});
