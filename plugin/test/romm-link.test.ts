import { describe, expect, test } from "bun:test";
import { resolveConfig } from "@rom-manager/contract";
import { Effect } from "effect";
import { trimRom } from "../src/domain/romm/client.js";
import { localCopies } from "../src/domain/romm/link.js";
import type { RomCandidate } from "../src/domain/scanner.js";
import type { Cache } from "../src/services/cache.js";
import { hostIdsOf, scanRomm } from "../src/services/romm.js";
import { registryWith } from "./registry.js";

const rom = (id: number, slug: string, fsName: string, extra: object = {}) =>
	trimRom({
		id,
		fs_name: fsName,
		platform_id: 1,
		platform_slug: slug,
		platform_fs_slug: slug,
		updated_at: "2026-01-01T00:00:00+00:00",
		...extra,
	});

const local = (platform: string, relPath: string): RomCandidate => ({
	platform,
	rootDir: `/mnt/games/roms/${platform}`,
	absPath: `/mnt/games/roms/${platform}/${relPath}`,
	relPath,
	ext: ".iso",
	stem: relPath,
	isArchive: false,
	isFolder: false,
	gameDir: `/mnt/games/roms/${platform}/${relPath.split("/")[0]}`,
});

describe("a RomM title the host has on disk", () => {
	test("is the local one when system and top-level name agree", () => {
		const gt = local("psp", "Gran Turismo (Europe)/Gran Turismo (Europe).iso");
		const mk = local("n64", "Mario Kart 64 (Europe) (Rev A).n64");
		const copies = localCopies(
			[
				rom(1, "psp", "Gran Turismo (Europe)"),
				rom(2, "n64", "Mario Kart 64 (Europe) (Rev A).n64"),
				rom(3, "n64", "Super Mario 64 (Europe).n64"),
				rom(4, "ps2", "Gran Turismo (Europe)"),
			],
			[gt, mk],
			registryWith(),
		);
		expect([...copies.keys()]).toEqual([1, 2]);
		expect(copies.get(1)).toBe(gt);
	});

	test("a game one folder down links by its own name; the top name still wins", () => {
		const dkc: RomCandidate = {
			...local("wiiu", "roms/Base Games/DKC [ARKP01]"),
			isFolder: true,
		};
		const forza = local("xbox360", "roms/Forza Horizon (Europe).iso");
		const top = local("xbox360", "Forza Horizon (Europe).iso");
		const copies = localCopies(
			[
				rom(1, "wiiu", "DKC [ARKP01]"),
				rom(2, "xbox360", "Forza Horizon (Europe).iso"),
				rom(3, "xbox360", "roms"),
			],
			[dkc, forza, top],
			registryWith(),
		);
		expect(copies.get(1)).toBe(dkc);
		expect(copies.get(2)).toBe(top);
		expect(copies.get(3)).toBe(forza);
	});

	test("maps the host's id of the local entry to the RomM title", () => {
		expect(
			hostIdsOf(
				[
					{ id: "aa", external_id: "psp/Gran Turismo (Europe)" },
					{ id: "bb", external_id: "romm/romm.lan/7" },
					{ id: "cc", external_id: "psp/Other" },
				],
				{ "psp/Gran Turismo (Europe)": { remote: "romm/romm.lan/1" } },
			),
		).toEqual({
			"custom:aa": "romm/romm.lan/1",
			"custom:bb": "romm/romm.lan/7",
		});
	});
});

describe("listing a server", () => {
	const config = resolveConfig({
		sources: [
			{
				kind: "romm",
				url: "https://romm.lan",
				token: "rmm_x",
				downloadFolder: "/tmp/romm-dl",
			},
		],
	});
	const store = (value: Cache) => {
		let v = value;
		return {
			get: Effect.sync(() => v),
			update: (f: (c: Cache) => Cache) =>
				Effect.sync(() => {
					v = f(v);
				}),
		};
	};
	const server = (calls: string[]) =>
		(async (input: string | URL | Request) => {
			const url = String(input);
			calls.push(url.replace("https://romm.lan", ""));
			const json = (body: unknown) =>
				new Response(JSON.stringify(body), {
					headers: { "content-type": "application/json" },
				});
			if (url.includes("/api/platforms")) {
				return json([{ id: 1, slug: "psp", fs_slug: "psp" }]);
			}
			if (url.includes("/api/roms?")) {
				return json({
					items: [
						rom(1, "psp", "Gran Turismo (Europe)"),
						rom(2, "psp", "Ridge Racer 2.iso", {
							has_simple_single_file: true,
						}),
						rom(3, "psp", "Folder Game"),
					],
					total: 3,
				});
			}
			if (url.endsWith("/api/roms/3")) {
				return json(
					rom(3, "psp", "Folder Game", {
						full_path: "roms/psp/Folder Game",
						files: [
							{
								id: 9,
								file_name: "game.iso",
								file_size_bytes: 3,
								full_path: "roms/psp/Folder Game/game.iso",
								category: "game",
							},
						],
					}),
				);
			}
			return new Response("no", { status: 404 });
		}) as typeof fetch;

	test("asks for files only where a download needs them, and once", async () => {
		const calls: string[] = [];
		const cache = store({});
		const gt = local("psp", "Gran Turismo (Europe)/Gran Turismo (Europe).iso");
		const first = await Effect.runPromise(
			scanRomm(config, cache, registryWith(), server(calls), [gt]),
		);
		// The copy on disk is listed once, as the local title; the other two come from the server.
		expect(first.local[0]?.linked?.externalId).toBe("romm/romm.lan/1");
		expect(first.candidates.map((c) => c.remote?.externalId)).toEqual([
			"romm/romm.lan/2",
			"romm/romm.lan/3",
		]);
		expect(calls.filter((c) => c.startsWith("/api/roms/"))).toEqual([
			"/api/roms/3",
		]);
		await Effect.runPromise(
			scanRomm(config, cache, registryWith(), server(calls), [gt]),
		);
		expect(calls.filter((c) => c.startsWith("/api/roms/")).length).toBe(1);
	});
});
