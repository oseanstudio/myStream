// Save sync between two hosts through one RomM server. The server is a fake that decides as RomM
// 5.3.1 does (backend/endpoints/sync.py, handler/sync/comparison.py, the slot check in
// endpoints/saves.py): pairs on (rom, slot), newest row per slot, per-device sync times, a 409 for
// an upload whose slot moved since this device last synced it.
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import * as crypto from "node:crypto";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { Effect } from "effect";
import type { ClientSave, RommSave } from "../src/domain/romm/client.js";
import { RommError } from "../src/domain/romm/client.js";
import { makeActivity } from "../src/services/activity.js";
import type { Cache } from "../src/services/cache.js";
import type { HostEmulators, HostUnit } from "../src/services/host.js";
import {
	_armedForTests,
	pullSaves,
	pushSaves,
	resolveConflict,
	type SaveDeps,
	type SaveSession,
	type SavesClient,
} from "../src/services/saves.js";

const md5 = (b: Uint8Array) => crypto.createHash("md5").update(b).digest("hex");
const bytes = (s: string) => new TextEncoder().encode(s);

/** RomM, in memory. */
const makeServer = () => {
	let clock = Date.UTC(2026, 9, 6, 10);
	const tick = () => {
		clock += 1000;
		return new Date(clock).toISOString();
	};
	const rows: (RommSave & { data: Uint8Array })[] = [];
	const syncs = new Map<string, string>(); // `${device}/${saveId}` → last_synced_at
	let nextId = 1;
	const newest = (romId: number, slot: string) =>
		rows
			.filter((r) => r.rom_id === romId && r.slot === slot)
			.sort((a, b) =>
				(b.updated_at ?? "").localeCompare(a.updated_at ?? ""),
			)[0];
	const client = (device: string): SavesClient =>
		({
			negotiate: async (
				deviceId: string,
				saves: ReadonlyArray<ClientSave>,
				romIds: ReadonlyArray<number>,
			) => {
				const operations = [];
				const slots = new Set(
					rows
						.filter((r) => r.slot && romIds.includes(r.rom_id))
						.map((r) => `${r.rom_id}/${r.slot}`),
				);
				const matched = new Set<number>();
				for (const c of saves) {
					const s = newest(c.rom_id, c.slot);
					if (!s) {
						operations.push({
							action: "upload" as const,
							rom_id: c.rom_id,
							file_name: c.file_name,
							slot: c.slot,
							reason: "new",
						});
						continue;
					}
					matched.add(s.id);
					const synced = syncs.get(`${deviceId}/${s.id}`);
					const base = {
						rom_id: s.rom_id,
						save_id: s.id,
						file_name: s.file_name,
						slot: s.slot,
						server_updated_at: s.updated_at,
						server_content_hash: s.content_hash,
					};
					let action: "upload" | "download" | "conflict" | "no_op";
					if (c.content_hash && c.content_hash === s.content_hash)
						action = "no_op";
					else if (synced) {
						const cc = c.updated_at > synced;
						const sc = (s.updated_at ?? "") > synced;
						action =
							cc && sc ? "conflict" : cc ? "upload" : sc ? "download" : "no_op";
					} else
						action =
							c.updated_at > (s.updated_at ?? "")
								? "upload"
								: c.updated_at < (s.updated_at ?? "")
									? "download"
									: "conflict";
					operations.push({ action, reason: action, ...base });
				}
				for (const key of slots) {
					const [rom, slot] = key.split("/") as [string, string];
					const s = newest(Number(rom), slot);
					if (!s || matched.has(s.id)) continue;
					const synced = syncs.get(`${deviceId}/${s.id}`);
					if (synced && (s.updated_at ?? "") <= synced) continue;
					operations.push({
						action: "download" as const,
						reason: "server only",
						rom_id: s.rom_id,
						save_id: s.id,
						file_name: s.file_name,
						slot: s.slot,
						server_updated_at: s.updated_at,
						server_content_hash: s.content_hash,
					});
				}
				return { session_id: 1, operations };
			},
			saveContent: async (id: number, deviceId: string) => {
				const r = rows.find((x) => x.id === id);
				if (!r) throw new RommError("gone", 404);
				syncs.set(`${deviceId}/${r.id}`, r.updated_at ?? "");
				return r.data;
			},
			putSave: async (p) => {
				const latest = newest(p.romId, p.slot);
				if (latest && p.deviceId && !p.overwrite) {
					const synced = syncs.get(`${p.deviceId}/${latest.id}`);
					if (!synced || synced < (latest.updated_at ?? ""))
						throw new RommError("RomM has a newer copy", 409);
				}
				const row = {
					id: nextId++,
					rom_id: p.romId,
					file_name: `${p.slot} [tag]`,
					emulator: p.emulator,
					slot: p.slot,
					content_hash: md5(p.bytes),
					updated_at: tick(),
					download_path: null,
					data: p.bytes,
				};
				rows.push(row);
				if (p.deviceId) syncs.set(`${p.deviceId}/${row.id}`, row.updated_at);
				return row;
			},
			saves: async (romId: number) => rows.filter((r) => r.rom_id === romId),
			bytes: async (p: string) =>
				rows.find((r) => r.download_path === p)?.data ?? new Uint8Array(),
			slotHistory: async (romId: number, slot: string) =>
				rows
					.filter((r) => r.rom_id === romId && r.slot === slot)
					.sort((a, b) =>
						(b.updated_at ?? "").localeCompare(a.updated_at ?? ""),
					),
			memoryCards: async () => [],
			createMemoryCard: async () => ({ id: 1, emulator: "x", name: "x" }),
			cardVersions: async () => [],
			cardContent: async () => new Uint8Array(),
			putCardVersion: async () => ({ id: 1, file_name: "x" }),
			states: async () => [],
			putState: async () => ({ id: 1, rom_id: 1, file_name: "x" }),
			stateContent: async () => new Uint8Array(),
			played: async () => {},
			playing: async () => {},
			_device: device,
		}) as SavesClient;
	return {
		client,
		rows,
		legacy: (romId: number, name: string, data: Uint8Array) =>
			rows.push({
				id: nextId++,
				rom_id: romId,
				file_name: name,
				emulator: "rpcs3",
				slot: null,
				content_hash: md5(data),
				updated_at: tick(),
				download_path: `/raw/${name}`,
				data,
			}),
	};
};

/**
 * One host: its emulator's save units in memory, packed and restored through its state folder. Its
 * clock runs an hour behind the server's, as a host's may.
 */
const makeHost = (stateDir: string, writtenAtStart = false) => {
	const units = new Map<string, { data: Uint8Array; modified: number }>();
	let clock = Date.UTC(2026, 9, 6, 9);
	const later = (ms: number) => {
		clock += ms;
		return clock;
	};
	const host = {
		units: () =>
			Effect.succeed(
				[...units].map(
					([name, u]): HostUnit => ({
						kind: "save",
						name,
						size: u.data.length,
						files: 1,
						modified: u.modified,
						...(writtenAtStart ? { written_at_start: true } : {}),
					}),
				),
			),
		exportUnits: (
			_e: string,
			body: {
				units: ReadonlyArray<{ name: string; kind: string }>;
				dir: string;
			},
		) =>
			Effect.sync(() =>
				body.units.flatMap((u) => {
					const unit = units.get(u.name);
					if (!unit) return [];
					fs.mkdirSync(path.join(stateDir, body.dir), { recursive: true });
					fs.writeFileSync(path.join(stateDir, body.dir, u.name), unit.data);
					return [
						{
							kind: "save" as const,
							name: u.name,
							file: `${body.dir}/${u.name}`,
							size: unit.data.length,
							md5: md5(unit.data),
						},
					];
				}),
			),
		importUnits: (
			_e: string,
			body: { units: ReadonlyArray<{ name: string; file: string }> },
		) =>
			Effect.sync(() => {
				const u = body.units[0];
				if (!u) return [];
				units.set(u.name, {
					data: new Uint8Array(fs.readFileSync(path.join(stateDir, u.file))),
					modified: later(1000),
				});
				return [{ name: u.name, outcome: "applied" }];
			}),
	} as unknown as HostEmulators;
	return {
		host,
		play: (name: string, data: string) =>
			units.set(name, { data: bytes(data), modified: later(60_000) }),
		read: (name: string) => {
			const u = units.get(name);
			return u ? new TextDecoder().decode(u.data) : undefined;
		},
	};
};

const cacheOf = () => {
	let c: Cache = {};
	return {
		get: Effect.sync(() => c),
		update: (f: (c: Cache) => Cache) => Effect.sync(() => (c = f(c))),
		peek: () => c,
	};
};

const session: SaveSession = {
	externalId: "romm/romm.lan/7",
	title: "Demon's Souls",
	romId: 7,
	server: "romm.lan",
	emulator: "rpcs3",
	platform: "ps3",
};

let dirs: string[] = [];
const tmp = () => {
	const d = fs.mkdtempSync(path.join(os.tmpdir(), "rm-saves-"));
	dirs.push(d);
	return d;
};
beforeEach(() => _armedForTests.clear());
afterEach(() => {
	for (const d of dirs) fs.rmSync(d, { recursive: true, force: true });
	dirs = [];
});

const hostDeps = (
	server: ReturnType<typeof makeServer>,
	device: string,
	writtenAtStart = false,
) => {
	const stateDir = tmp();
	const h = makeHost(stateDir, writtenAtStart);
	const cache = cacheOf();
	const deps: SaveDeps = {
		host: h.host,
		client: server.client(device),
		deviceId: device,
		cache,
		stateDir,
		activity: makeActivity(undefined),
	};
	const cycle = (play?: [string, string]) =>
		Effect.runPromise(
			Effect.gen(function* () {
				yield* pullSaves(session, deps);
				if (play) h.play(...play);
				yield* pushSaves(session.externalId, deps);
			}),
		);
	return { h, deps, cache, cycle };
};

describe("saves between two hosts through RomM", () => {
	test("a save made on one host is restored on the next, and only changes travel", async () => {
		const server = makeServer();
		const a = hostDeps(server, "A");
		const b = hostDeps(server, "B");
		await a.cycle(["SAVE.tar", "act 1"]);
		expect(server.rows.map((r) => r.slot)).toEqual(["SAVE.tar"]);
		await b.cycle();
		expect(b.h.read("SAVE.tar")).toBe("act 1");
		// Unchanged on B: nothing goes up.
		await b.cycle();
		expect(server.rows).toHaveLength(1);
		// A plays on; B gets it.
		await a.cycle(["SAVE.tar", "act 2"]);
		await b.cycle();
		expect(b.h.read("SAVE.tar")).toBe("act 2");
		expect(server.rows).toHaveLength(2);
	});

	test("a save both hosts changed waits for the person; either pick wins cleanly", async () => {
		const server = makeServer();
		const a = hostDeps(server, "A");
		const b = hostDeps(server, "B");
		await a.cycle(["SAVE.tar", "act 1"]);
		await b.cycle();
		// B plays offline, A plays and uploads.
		b.h.play("SAVE.tar", "act 2 on B");
		await a.cycle(["SAVE.tar", "act 2 on A"]);
		await b.cycle();
		const conflicts = Object.values(b.cache.peek().conflicts ?? {});
		expect(conflicts.map((c) => c.slot)).toEqual(["SAVE.tar"]);
		expect(b.h.read("SAVE.tar")).toBe("act 2 on B");
		expect(server.rows.at(-1)?.data).toEqual(bytes("act 2 on A"));
		// Keep the server's.
		const c = conflicts[0];
		if (!c) throw new Error("no conflict");
		await Effect.runPromise(resolveConflict(c, "server", b.deps));
		expect(b.h.read("SAVE.tar")).toBe("act 2 on A");
		expect(b.cache.peek().conflicts).toEqual({});
	});

	test("keeping this host's copy sends it as the newest version", async () => {
		const server = makeServer();
		const a = hostDeps(server, "A");
		const b = hostDeps(server, "B");
		await a.cycle(["SAVE.tar", "act 1"]);
		await b.cycle();
		b.h.play("SAVE.tar", "mine");
		await a.cycle(["SAVE.tar", "theirs"]);
		await b.cycle();
		const c = Object.values(b.cache.peek().conflicts ?? {})[0];
		if (!c) throw new Error("no conflict");
		await Effect.runPromise(resolveConflict(c, "host", b.deps));
		expect(server.rows.at(-1)?.data).toEqual(bytes("mine"));
		await a.cycle();
		expect(a.h.read("SAVE.tar")).toBe("mine");
	});

	test("saves from before slots are taken into their slot once", async () => {
		const server = makeServer();
		server.legacy(7, "OLD-SAVE.tar", bytes("from 0.12"));
		const b = hostDeps(server, "B");
		await b.cycle();
		expect(server.rows.filter((r) => r.slot === "OLD-SAVE.tar")).toHaveLength(
			1,
		);
		expect(b.h.read("OLD-SAVE.tar")).toBe("from 0.12");
		await b.cycle();
		expect(server.rows).toHaveLength(2);
	});

	test("a host that has an older-format save already counts as synced, not in conflict", async () => {
		const server = makeServer();
		server.legacy(7, "OLD-SAVE.tar", bytes("same"));
		const b = hostDeps(server, "B");
		b.h.play("OLD-SAVE.tar", "same");
		await b.cycle();
		expect(b.cache.peek().conflicts ?? {}).toEqual({});
		expect(
			b.cache.peek().saveAnchors?.[session.externalId]?.["OLD-SAVE.tar"],
		).toBeDefined();
		// Its next change goes up as usual.
		await b.cycle(["OLD-SAVE.tar", "more"]);
		expect(server.rows.at(-1)?.data).toEqual(bytes("more"));
	});

	test("an empty save an emulator wrote at a game's first start never replaces the server's", async () => {
		const server = makeServer();
		const a = hostDeps(server, "A");
		await a.cycle(["0100.account.u.tar", "progress"]);
		const b = hostDeps(server, "B", true);
		b.h.play("0100.account.u.tar", "empty");
		await b.cycle();
		expect(b.h.read("0100.account.u.tar")).toBe("progress");
		expect(server.rows.at(-1)?.data).toEqual(bytes("progress"));
	});
});
