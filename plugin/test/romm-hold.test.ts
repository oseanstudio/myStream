import { afterAll, describe, expect, test } from "bun:test";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { decodeHostEvent } from "@punktfunk/host/core";
import { resolveConfig } from "@rom-manager/contract";
import { Effect, Result } from "effect";
import {
	type Rom,
	type RommClient,
	trimRom,
} from "../src/domain/romm/client.js";
import { makeActivity } from "../src/services/activity.js";
import type { Cache } from "../src/services/cache.js";
import type { HostEmulators } from "../src/services/host.js";
import {
	_toldForTests,
	accountOf,
	externalIdOfApp,
	hostIdsOf,
	rommHold,
} from "../src/services/romm.js";
import { profileOf, seatProfile } from "../src/services/saves.js";
import { registryWith } from "./registry.js";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "romm-hold-"));
const state = fs.mkdtempSync(path.join(os.tmpdir(), "romm-state-"));
afterAll(() => {
	fs.rmSync(root, { recursive: true, force: true });
	fs.rmSync(state, { recursive: true, force: true });
});

const file = (id: number, rel: string, category: string) => ({
	id,
	file_name: rel.split("/").pop() ?? rel,
	file_size_bytes: 3,
	full_path: `switch/Zelda/${rel}`,
	category,
});

const zelda: Rom = trimRom({
	id: 5,
	name: "Zelda",
	fs_name: "Zelda",
	fs_name_no_ext: "Zelda",
	full_path: "switch/Zelda",
	platform_id: 1,
	platform_slug: "switch",
	platform_fs_slug: "switch",
	files: [
		file(11, "base/Zelda.nsp", "game"),
		file(12, "update/Zelda v3.nsp", "update"),
		file(13, "dlc/Zelda DLC.nsp", "dlc"),
		file(14, "manual.pdf", "manual"),
	],
});

type Accounts = Record<string, { token: string; deviceId?: string }>;

const config = (saves: boolean, accounts?: Accounts) =>
	Effect.succeed(
		resolveConfig({
			sources: [
				{
					kind: "romm",
					url: "https://romm.lan",
					token: "rmm_x",
					downloadFolder: root,
					deviceId: "dev-1",
					saves,
					...(accounts ? { accounts } : {}),
				},
			],
		}),
	);

const cacheOf = (roms: Rom[]) => {
	let value: Cache = {
		romm: { "romm.lan": { at: 1, base: "https://romm.lan", roms } },
		hostIds: { "custom:5": "romm/romm.lan/5" },
	};
	return {
		get: Effect.sync(() => value),
		update: (f: (c: Cache) => Cache) => Effect.sync(() => (value = f(value))),
	};
};

const setup = (saves = false, accounts?: Accounts) => {
	const calls: string[] = [];
	/** The token behind each client made, and whose units the host was asked for. */
	const tokens: string[] = [];
	const whose: string[] = [];
	const devices: string[] = [];
	// The files are here: the host waited for the download before the hold.
	for (const f of zelda.files ?? []) {
		const dest = path.join(
			root,
			"switch",
			"5",
			f.full_path.replace("switch/Zelda/", ""),
		);
		fs.mkdirSync(path.dirname(dest), { recursive: true });
		fs.writeFileSync(dest, "abc");
	}
	const client = {
		romDetail: async () => zelda,
		firmware: async () => [
			{ id: 1, file_name: "prod.keys", file_size_bytes: 3 },
			{
				id: 2,
				file_name: "gone.keys",
				file_size_bytes: 3,
				missing_from_fs: true,
			},
			{ id: 3, file_name: "../evil", file_size_bytes: 3 },
		],
		download: async (p: string, dest: string) => {
			calls.push(`download ${p}`);
			fs.mkdirSync(path.dirname(dest), { recursive: true });
			fs.writeFileSync(dest, "key");
		},
		negotiate: async () => {
			calls.push("negotiate");
			return { session_id: 1, operations: [] };
		},
		saves: async () => [],
		memoryCards: async () => [],
		states: async () => [],
		playing: async () => {},
	} as unknown as RommClient;
	const host = {
		installContent: (
			_e: string,
			body: { kind: string; files: ReadonlyArray<string> },
		) => {
			calls.push(
				`install ${body.kind} ${body.files.map((f) => path.basename(f)).join(",")}`,
			);
			return Effect.succeed(body.files.map(() => ({ outcome: "applied" })));
		},
		units: (_e: string, _p: string, _g?: string, profile?: string) => {
			whose.push(profile ?? "owner");
			return Effect.succeed([]);
		},
		exportUnits: () => Effect.succeed([]),
	} as unknown as HostEmulators;
	const cache = cacheOf([zelda]);
	const activity = makeActivity(undefined);
	return {
		calls,
		tokens,
		whose,
		devices,
		activity,
		deps: {
			config: config(saves, accounts),
			cache,
			registry: Effect.succeed(registryWith("ryujinx")),
			client: (_base: string, token: string) => {
				tokens.push(token);
				return client;
			},
			host,
			activity,
			stateDir: state,
			deviceId: (_s: unknown, _c: unknown, profile?: { name: string }) => {
				devices.push(profile?.name ?? "owner");
				return Effect.succeed("dev-1");
			},
			emulatorOf: () => Effect.succeed("ryujinx" as string | undefined),
		},
	};
};

const anna = { id: "a1b2c3d4e5f6", name: "Anna" };

describe("the launch hold", () => {
	test("reads our external id out of the host's game id", () => {
		expect(externalIdOfApp("rom-manager:romm/romm.lan/5")).toBe(
			"romm/romm.lan/5",
		);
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
	});

	test("stages the system's firmware, and installs the update and DLC once", async () => {
		const s = setup();
		await Effect.runPromise(rommHold("custom:5", s.deps));
		expect(s.calls).toEqual([
			"download /api/firmware/1/content/prod.keys",
			"install update Zelda v3.nsp",
			"install dlc Zelda DLC.nsp",
		]);
		expect(fs.readdirSync(path.join(state, "firmware", "switch"))).toEqual([
			"prod.keys",
		]);
		// Again: the firmware is there and the add-ons are in.
		s.calls.length = 0;
		await Effect.runPromise(rommHold("custom:5", s.deps));
		expect(s.calls).toEqual([]);
	});

	test("an add-on the host finishes after the hold stopped waiting isn't installed again", async () => {
		const s = setup();
		const install = s.deps.host.installContent;
		const gone = new AbortController();
		s.deps.host = {
			...s.deps.host,
			installContent: (...a: Parameters<typeof install>) =>
				Effect.sync(() => gone.abort()).pipe(
					Effect.andThen(Effect.sleep("20 millis")),
					Effect.andThen(Effect.suspend(() => install(...a))),
				),
		} as HostEmulators;
		await Effect.runPromise(rommHold("custom:5", s.deps), {
			signal: gone.signal,
		}).catch(() => {});
		expect(s.calls).toContain("install update Zelda v3.nsp");
		s.calls.length = 0;
		s.deps.host = { ...s.deps.host, installContent: install } as HostEmulators;
		await Effect.runPromise(rommHold("custom:5", s.deps));
		expect(s.calls).toEqual(["install dlc Zelda DLC.nsp"]);
	});

	test("syncs saves only where the source keeps them and the emulator's saves are known", async () => {
		const s = setup(true);
		await Effect.runPromise(rommHold("custom:5", s.deps));
		expect(s.calls).toContain("negotiate");
		const quiet = setup(false);
		await Effect.runPromise(rommHold("custom:5", quiet.deps));
		expect(quiet.calls).not.toContain("negotiate");
	});

	test("a title that isn't ours returns at once", async () => {
		const s = setup();
		await Effect.runPromise(rommHold("steam:570", s.deps));
		expect(s.calls).toEqual([]);
	});
});

describe("a person on another seat", () => {
	test("syncs their seat's saves as their own RomM account", async () => {
		const s = setup(true, { [anna.id]: { token: "rmm_anna" } });
		await Effect.runPromise(rommHold("custom:5", s.deps, anna));
		expect(s.calls).toContain("negotiate");
		expect(s.tokens).toEqual(["rmm_x", "rmm_anna"]);
		expect(s.devices).toEqual(["Anna"]);
		expect(new Set(s.whose)).toEqual(new Set([anna.id]));
		// The owner's launch of the same title stays on the source's own sign-in.
		const owner = setup(true, { [anna.id]: { token: "rmm_anna" } });
		await Effect.runPromise(rommHold("custom:5", owner.deps));
		expect(owner.tokens).toEqual(["rmm_x"]);
		expect(new Set(owner.whose)).toEqual(new Set(["owner"]));
	});

	test("without an account, their saves stay on their seat and the activity says so once", async () => {
		_toldForTests.clear();
		const s = setup(true);
		await Effect.runPromise(rommHold("custom:5", s.deps, anna));
		await Effect.runPromise(rommHold("custom:5", s.deps, anna));
		expect(s.calls).not.toContain("negotiate");
		expect(s.whose).toEqual([]);
		expect(s.devices).toEqual([]);
		expect(
			s.activity.list().filter((l) => l.text.includes("stay on this seat")),
		).toEqual([
			expect.objectContaining({
				text: "Zelda — saves stay on this seat; sign Anna in to RomM to sync them",
			}),
		]);
	});

	test("is named by the event's seat, never by the profile alone", () => {
		const game = {
			app: "custom:5",
			profile: { id: anna.id, display_name: "Anna" },
		};
		expect(profileOf(game)).toEqual(anna);
		expect(seatProfile({ game, seat: "Anna" } as never)).toEqual(anna);
		// The owner's own launch names the owner's profile too, without a seat.
		expect(seatProfile({ game })).toBeUndefined();
		expect(profileOf({ app: "custom:5" })).toBeUndefined();
	});

	test("keeps its seat and profile through the host's event decoder", () => {
		const ev = decodeHostEvent({
			kind: "game.exited",
			schema: 1,
			seq: 7,
			ts_ms: 0,
			reason: "exited",
			seat: "Anna",
			game: {
				app: "custom:5",
				title: "Zelda",
				client: "Anna's Deck",
				plane: "native",
				profile: { id: anna.id, display_name: "Anna" },
			},
		});
		if (Result.isFailure(ev) || ev.success.kind !== "game.exited")
			throw new Error("game.exited did not decode");
		expect(ev.success.seat).toBe("Anna");
		expect(seatProfile(ev.success)).toEqual(anna);
	});

	test("an account is theirs only with a token", () => {
		const source = Effect.runSync(
			config(true, {
				[anna.id]: { token: "rmm_anna", deviceId: "dev-a" },
				blank: { token: " " },
			}),
		).sources[0];
		if (!source) throw new Error("no source");
		expect(accountOf(source)).toEqual({ token: "rmm_x", deviceId: "dev-1" });
		expect(accountOf(source, anna)).toEqual({
			token: "rmm_anna",
			deviceId: "dev-a",
		});
		expect(accountOf(source, { id: "blank", name: "B" })).toBeUndefined();
		expect(accountOf(source, { id: "ben", name: "Ben" })).toBeUndefined();
	});
});

describe("accounts in config.json", () => {
	const raw = (accounts?: unknown) => ({
		sources: [
			{
				kind: "romm",
				url: "https://romm.lan",
				token: "rmm_x",
				...(accounts ? { accounts } : {}),
			},
		],
	});

	test("parse beside the source's own token, and stay absent when unset", () => {
		expect(
			resolveConfig(raw({ [anna.id]: { token: "rmm_anna", deviceId: "d" } }))
				.sources[0]?.accounts,
		).toEqual({ [anna.id]: { token: "rmm_anna", deviceId: "d" } });
		expect(resolveConfig(raw()).sources[0]?.accounts).toBeUndefined();
	});

	test("refuse an account without a token", () => {
		expect(() =>
			resolveConfig(raw({ [anna.id]: { deviceId: "d" } })),
		).toThrow();
	});
});
