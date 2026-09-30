import { afterAll, describe, expect, test } from "bun:test";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { resolveConfig } from "@rom-manager/contract";
import { Effect } from "effect";
import { type Rom, trimRom } from "../src/domain/romm/client.js";
import {
	type FirmwareClient,
	stageFirmware,
} from "../src/domain/romm/firmware.js";
import type { Cache } from "../src/services/cache.js";
import {
	localIdsOf,
	type PrepareHost,
	prepareLocal,
} from "../src/services/prepare.js";
import { rommHold } from "../src/services/romm.js";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "romm-fw-"));
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

const server = (
	files: { id: number; file_name: string; file_size_bytes: number }[],
) => {
	const asked: string[] = [];
	const client: FirmwareClient = {
		firmware: async () => files,
		download: async (p, dest) => {
			asked.push(p);
			fs.writeFileSync(dest, "BIOS");
		},
	};
	return { asked, client };
};

/** A host that records what it was asked to prepare. */
const host = () => {
	const calls: [string, unknown][] = [];
	const prepare: PrepareHost = (emulator, body) => {
		calls.push([emulator, body]);
		return Effect.succeed([]);
	};
	return { calls, prepare };
};

describe("staging firmware", () => {
	test("fetches only what the folder lacks, and never an unsafe name", async () => {
		const dir = path.join(root, "stage", "ps2");
		fs.mkdirSync(dir, { recursive: true });
		fs.writeFileSync(path.join(dir, "scph39001.bin"), "BIOS");
		const s = server([
			{ id: 1, file_name: "scph39001.bin", file_size_bytes: 4 },
			{ id: 2, file_name: "scph70012.bin", file_size_bytes: 4 },
			{ id: 3, file_name: "../evil.bin", file_size_bytes: 4 },
		]);
		expect(await stageFirmware(s.client, 7, dir)).toBe(true);
		expect(s.asked).toEqual(["/api/firmware/2/content/scph70012.bin"]);
		expect(fs.existsSync(path.join(root, "stage", "evil.bin"))).toBe(false);
	});

	test("a platform the server has no firmware for stages nothing", async () => {
		const dir = path.join(root, "stage", "snes");
		expect(await stageFirmware(server([]).client, 7, dir)).toBe(false);
		expect(fs.existsSync(dir)).toBe(false);
	});
});

describe("preparing the emulator", () => {
	const game: Rom = trimRom({
		id: 5,
		name: "Game",
		fs_name: "Game.chd",
		fs_name_no_ext: "Game",
		full_path: "psx/Game.chd",
		platform_id: 1,
		platform_slug: "psx",
		platform_fs_slug: "psx",
		files: [
			{
				id: 11,
				file_name: "Game.chd",
				file_size_bytes: 3,
				full_path: "psx/Game.chd",
				category: "game",
			},
		],
	});
	const config = Effect.succeed(
		resolveConfig({
			sources: [
				{
					kind: "romm",
					url: "https://romm.lan",
					token: "rmm_x",
					downloadFolder: path.join(root, "roms"),
				},
			],
		}),
	);
	const cache = (extra: Partial<Cache>) => ({
		get: Effect.succeed({
			romm: { "romm.lan": { at: 1, base: "https://romm.lan", roms: [game] } },
			...extra,
		} as Cache),
		update: () => Effect.void,
	});

	test("a RomM launch stages the server's firmware and hands it to the host", async () => {
		const h = host();
		const fw = path.join(root, "fw");
		await Effect.runPromise(
			rommHold("custom:1", {
				config,
				cache: cache({ hostIds: { "custom:1": "romm/romm.lan/5" } }),
				client: () => ({
					romDetail: async () => game,
					download: async (_p: string, dest: string) => {
						fs.mkdirSync(path.dirname(dest), { recursive: true });
						fs.writeFileSync(dest, "abc");
					},
					firmware: async () => [
						{ id: 9, file_name: "scph5501.bin", file_size_bytes: 3 },
					],
				}),
				prepare: h.prepare,
				stateDir: fw,
			}),
		);
		expect(h.calls).toEqual([
			["duckstation", { platform: "psx", firmware_dir: "firmware/psx" }],
		]);
		expect(
			fs.existsSync(path.join(fw, "firmware", "psx", "scph5501.bin")),
		).toBe(true);
	});

	test("a local title's emulator is prepared without firmware", async () => {
		const h = host();
		await Effect.runPromise(
			prepareLocal("custom:2", {
				config,
				cache: cache({ localIds: { "custom:2": "ps2/Crazy Taxi.iso" } }),
				prepare: h.prepare,
			}),
		);
		expect(h.calls).toEqual([["pcsx2", { platform: "Sony - PlayStation 2" }]]);
		await Effect.runPromise(
			prepareLocal("custom:3", {
				config,
				cache: cache({}),
				prepare: h.prepare,
			}),
		);
		expect(h.calls.length).toBe(1);
	});

	test("only titles no server lists are local", () => {
		expect(
			localIdsOf(
				[
					{ id: "1", external_id: "romm/romm.lan/5" },
					{ id: "2", external_id: "ps2/Crazy Taxi.iso" },
					{ id: "3", external_id: "psx/Linked.chd" },
					{ id: "4" },
				],
				{ "psx/Linked.chd": { remote: "romm/romm.lan/6" } },
			),
		).toEqual({ "custom:2": "ps2/Crazy Taxi.iso" });
	});
});
