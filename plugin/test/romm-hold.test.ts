import { afterAll, describe, expect, test } from "bun:test";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { resolveConfig } from "@rom-manager/contract";
import { Effect } from "effect";
import {
	type Rom,
	type RommClient,
	trimRom,
} from "../src/domain/romm/client.js";
import { makeActivity } from "../src/services/activity.js";
import type { Cache } from "../src/services/cache.js";
import type { HostEmulators } from "../src/services/host.js";
import { externalIdOfApp, hostIdsOf, rommHold } from "../src/services/romm.js";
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

const config = (saves: boolean) =>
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

const setup = (saves = false) => {
	const calls: string[] = [];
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
		units: () => Effect.succeed([]),
		exportUnits: () => Effect.succeed([]),
	} as unknown as HostEmulators;
	const cache = cacheOf([zelda]);
	const activity = makeActivity(undefined);
	return {
		calls,
		activity,
		deps: {
			config: config(saves),
			cache,
			registry: Effect.succeed(registryWith("ryujinx")),
			client: () => client,
			host,
			activity,
			stateDir: state,
			deviceId: () => Effect.succeed("dev-1"),
			emulatorOf: () => Effect.succeed("ryujinx" as string | undefined),
		},
	};
};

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
