// A RomM server listed from chosen collections: what is asked for, and what a collection that is
// gone leaves in the list.
import { describe, expect, test } from "bun:test";
import { type RommCollection, resolveConfig } from "@rom-manager/contract";
import { Effect } from "effect";
import { makeClient } from "../src/domain/romm/client.js";
import type { Cache } from "../src/services/cache.js";
import { scanRomm } from "../src/services/romm.js";
import { registryWith } from "./registry.js";

const rom = (id: number, siblings: number[] = []) => ({
	id,
	fs_name: `Game ${id}.sfc`,
	fs_name_no_ext: `Game ${id}`,
	fs_size_bytes: 3,
	platform_id: 1,
	platform_slug: "snes",
	platform_fs_slug: "snes",
	updated_at: "2026-01-01T00:00:00+00:00",
	has_simple_single_file: true,
	sibling_roms: siblings.map((x) => ({ id: x, fs_name_no_ext: `Game ${x}` })),
});

/** Collection 1 and smart collection 1 share game 2; games 4 and 5 are versions of one game. */
const HELD: Record<string, object[]> = {
	"collection_id=1": [rom(1), rom(2), rom(4, [5])],
	"smart_collection_id=1": [rom(2), rom(3), rom(5, [4])],
};
const LIBRARY = [1, 2, 3, 4, 5, 6].map((id) => rom(id));

const ONE: RommCollection = { kind: "collection", id: 1, name: "One" };
const SMART: RommCollection = { kind: "smart", id: 1, name: "Smart" };
const GONE: RommCollection = { kind: "collection", id: 9, name: "Nine" };

const server = () => {
	const calls: string[] = [];
	const state: { cache: Cache; down: boolean } = { cache: {}, down: false };
	const fetchImpl = async (input: string) => {
		const url = new URL(input);
		calls.push(`${url.pathname}${url.search}`);
		if (state.down) return new Response("no", { status: 502 });
		if (url.pathname === "/api/platforms")
			return Response.json([{ id: 1, slug: "snes", fs_slug: "snes" }]);
		if (url.pathname === "/api/collections")
			return Response.json([{ id: 1, name: "One", rom_count: 3, rom_ids: [] }]);
		if (url.pathname === "/api/collections/smart")
			return Response.json([{ id: 1, name: "Smart", rom_count: 3 }]);
		if (url.pathname === "/api/roms") {
			const filter = [...url.searchParams].find(([k]) =>
				k.endsWith("collection_id"),
			);
			// RomM's answer to a filter it can't apply is the whole library.
			const items = (filter && HELD[filter.join("=")]) || LIBRARY;
			return Response.json({ items, total: items.length });
		}
		return new Response("no", { status: 404 });
	};
	const scan = async (collections: RommCollection[], extra: object = {}) => {
		calls.length = 0;
		const out = await Effect.runPromise(
			scanRomm(
				resolveConfig({
					sources: [
						{
							kind: "romm",
							url: "https://romm.lan",
							token: "rmm_x",
							downloadFolder: "/dl",
							...(collections.length > 0 ? { collections } : {}),
							...extra,
						},
					],
				}),
				{
					get: Effect.sync(() => state.cache),
					update: (f) =>
						Effect.sync(() => {
							state.cache = f(state.cache);
						}),
				},
				registryWith("retroarch"),
				fetchImpl,
			),
		);
		return {
			ids: out.candidates.map((c) =>
				Number(c.remote?.externalId.split("/").at(-1)),
			),
			warnings: out.warnings,
		};
	};
	return { calls, state, fetchImpl, scan };
};

describe("chosen collections", () => {
	test("none chosen asks for the whole library, and for no collection", async () => {
		const s = server();
		expect(await s.scan([], { allVersions: true })).toEqual({
			ids: [1, 2, 3, 4, 5, 6],
			warnings: [],
		});
		const asked = s.calls.filter((c) => /collection/.test(c));
		expect(asked).toEqual([]);
		const query = new URL(
			`https://romm.lan${s.calls.find((c) => c.startsWith("/api/roms?"))}`,
		).searchParams;
		expect([...query.keys()].sort()).toEqual([
			"limit",
			"offset",
			"order_by",
			"order_dir",
			"platform_ids",
			"with_char_index",
			"with_files",
			"with_provider_metadata",
			"with_rom_id_index",
		]);
	});

	test("two are listed together, a shared game once, two versions as one entry", async () => {
		const s = server();
		expect(await s.scan([ONE, SMART])).toEqual({
			ids: [1, 2, 4, 3],
			warnings: [],
		});
		expect((await s.scan([ONE, SMART], { allVersions: true })).ids).toEqual([
			1, 2, 4, 3, 5,
		]);
	});

	test("one that is gone is left out with a warning, and never asked for", async () => {
		const s = server();
		expect(await s.scan([ONE, GONE])).toEqual({
			ids: [1, 2, 4],
			warnings: [
				'https://romm.lan no longer has the collection "Nine" you chose. The others are listed; choose again under Sources.',
			],
		});
		expect(s.calls.some((c) => c.includes("collection_id=9"))).toBe(false);
	});

	test("with all of them gone nothing is listed, and a warning says so", async () => {
		const s = server();
		expect(await s.scan([GONE])).toEqual({
			ids: [],
			warnings: [
				"https://romm.lan lists no games — it no longer has any of the collections you chose. Choose others under Sources.",
			],
		});
		expect(s.calls.some((c) => c.startsWith("/api/roms?"))).toBe(false);
	});

	test("an outage lists what this choice listed last, never what another one did", async () => {
		const s = server();
		await s.scan([]);
		s.state.down = true;
		expect((await s.scan([ONE])).ids).toEqual([]);
		// The cached list is still there for the choice it was taken for.
		expect((await s.scan([])).ids).toEqual([1, 2, 3, 4, 5, 6]);
		s.state.down = false;
		await s.scan([ONE]);
		s.state.down = true;
		expect((await s.scan([ONE])).ids).toEqual([1, 2, 4]);
	});
});

describe("the server's collections", () => {
	test("are the plain ones and the smart ones, with their size", async () => {
		const s = server();
		const client = makeClient("https://romm.lan", "rmm_x", s.fetchImpl);
		expect(await client.collections()).toEqual([
			{ kind: "collection", id: 1, name: "One", roms: 3 },
			{ kind: "smart", id: 1, name: "Smart", roms: 3 },
		]);
	});

	test("a server without smart ones lists the plain; a sign-in without the right says so", async () => {
		const answer = (status: Record<string, number>) => (url: string) => {
			const code = status[new URL(url).pathname] ?? 200;
			return Promise.resolve(
				code === 200
					? Response.json([{ id: 1, name: "One" }])
					: new Response("no", { status: code }),
			);
		};
		const list = (status: Record<string, number>) =>
			makeClient("https://romm.lan", "rmm_x", answer(status)).collections();
		expect(await list({ "/api/collections/smart": 422 })).toEqual([
			{ kind: "collection", id: 1, name: "One", roms: 0 },
		]);
		expect(list({ "/api/collections": 403 })).rejects.toThrow(
			"This host's sign-in can't read RomM's collections. Sign in again under Sources.",
		);
	});
});
