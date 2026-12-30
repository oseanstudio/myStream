// The wire contract: whatever the server ENCODES, the client must be able to DECODE.
//
// A whole class of bug is invisible to unit tests of either side: the HttpApi response path
// serialises a present-but-undefined key as `null`, which `X | undefined` then refuses on the way
// back in (0.3.1 shipped exactly that). So these tests drive the REAL `makeApi` handler stack
// through `toWebHandler` and decode the bytes with the shared contract schemas. They also pin
// the rule that replaced the whole-config PUT: each action changes one thing, and a token never
// goes back to the page.
import { describe, expect, test } from "bun:test";
import {
	type CacheStore,
	type ConfigService,
	type HostClientService,
	localFolder,
	type SyncEngine,
} from "@punktfunk/plugin-kit";
import {
	CollectionView,
	EngineStatus,
	GamesPage,
	GameView,
	HomeView,
	type RawConfig,
	type RomConfigSchema,
	resolveConfig,
	SettingsView,
	SourceView,
	type SyncReport,
	SystemView,
} from "@rom-manager/contract";
import { Effect, Schema, Stream } from "effect";
import { HttpRouter } from "effect/http";
import { makeActivity } from "../src/services/activity.js";
import { makeApi } from "../src/services/api.js";
import type { CacheSchema } from "../src/services/cache.js";
import type { RomSyncService } from "../src/services/engine.js";
import type { HostEmulators } from "../src/services/host.js";
import { makeSignIns } from "../src/services/sources.js";
import { registryWith } from "./registry.js";

const REPORT: SyncReport = {
	considered: 2,
	included: 1,
	skipped: [
		{
			external_id: "snes/B.sfc",
			title: "B",
			reason: "no copy of snes9x on this host",
		},
	],
	excluded: [],
	warnings: [],
	truncated: 0,
	perPlatform: { snes: 1 },
	overWarn: false,
};

const stubDeps = (raw: RawConfig = {}, profiles: unknown = []) => {
	let file: RawConfig = {
		roots: [{ dir: "/roms/snes", platform: "snes" }],
		sources: [{ kind: "romm", url: "https://romm.lan", token: "rmm_secret" }],
		...raw,
	};
	const engine = {
		status: Effect.succeed({
			syncing: false,
			lastSync: undefined,
			lastReport: undefined,
		}),
		sync: () => Effect.succeed({ _tag: "Synced", report: REPORT }),
		reconfigure: Effect.void,
	} as unknown as SyncEngine<SyncReport>;
	const sync: RomSyncService = {
		engine,
		preview: Effect.succeed({
			entries: [
				{
					external_id: "snes/A.sfc",
					title: "A",
					launch: { kind: "emulator", value: "retroarch", args: [] },
					detect: { install_dir: "/roms/snes" },
				},
			],
			report: REPORT,
			titles: {
				"snes/A.sfc": {
					platform: "snes",
					dir: "/roms/snes",
					source: "/roms/snes",
				},
			},
		}),
		failure: Effect.succeed(undefined),
		access: Effect.succeed({ "/roms/snes": "pending" }),
		folderOf: () => localFolder(),
		unread: Effect.succeed({}),
		registry: Effect.succeed(registryWith("retroarch")),
		detected: Effect.succeed([
			{
				id: "retroarch",
				name: "RetroArch",
				kind: "flatpak",
				exe: "flatpak run org.libretro.RetroArch",
			},
		]),
		requests: Effect.succeed({}),
		forgetAnswers: () => {},
		emulatorOf: () => Effect.succeed("retroarch"),
		status: Effect.succeed({
			rootsConfigured: 1,
			os: "linux",
			syncing: false,
			lastSync: null,
			lastReport: null,
			detectedAt: null,
			paths: { dir: "/s", config: "/s/config.json", cache: "/s/cache.json" },
		}),
		statusChanges: Stream.empty,
	};
	const config = {
		load: Effect.sync(() => resolveConfig(file)),
		loadRaw: Effect.sync(() => file),
		saveRaw: (next: unknown) =>
			Effect.sync(() => {
				file = next as RawConfig;
				return resolveConfig(file);
			}),
		changes: Stream.empty,
		path: "/s/config.json",
	} as unknown as ConfigService<typeof RomConfigSchema>;
	const cache = {
		get: Effect.succeed({}),
		update: () => Effect.void,
		path: "/s/cache.json",
	} as unknown as CacheStore<typeof CacheSchema>;
	const asked: unknown[] = [];
	const host: HostClientService = {
		request: (_method, path, body) => {
			if (path === "/profiles") return Effect.succeed(profiles);
			asked.push(body);
			const paths =
				(body as { paths?: Array<{ path: string } | string> }).paths ?? [];
			return Effect.succeed(
				paths.map((e) => ({
					path: typeof e === "string" ? e : e.path,
					outcome: "pending",
				})),
			);
		},
		facade: {} as HostClientService["facade"],
	};
	const emulators = {
		units: () => Effect.succeed([]),
		firmware: () => Effect.succeed(undefined),
	} as unknown as HostEmulators;
	const activity = makeActivity(undefined);
	activity.add({ level: "info", text: "A — downloaded", game: "snes/A.sfc" });
	return {
		deps: {
			sync,
			config,
			cache,
			host,
			emulators,
			activity,
			signIns: makeSignIns({ config, activity, version: "1.0.0" }),
			saveDeps: () => Effect.fail(new Error("no saves")),
		},
		file: () => file,
		asked,
	};
};

const call = async (
	method: string,
	path: string,
	body?: unknown,
	stub = stubDeps(),
): Promise<unknown> => {
	const { handler, dispose } = HttpRouter.toWebHandler(makeApi(stub.deps));
	try {
		const response = await handler(
			new Request(`http://localhost${path}`, {
				method,
				...(body === undefined
					? {}
					: {
							body: JSON.stringify(body),
							headers: { "content-type": "application/json" },
						}),
			}),
		);
		const text = await response.text();
		expect({ status: response.status, text }).toMatchObject({ status: 200 });
		return text === "" ? undefined : JSON.parse(text);
	} finally {
		await dispose();
	}
};

describe("every screen decodes on the client", () => {
	test("home, games, a game, systems, sources, settings, status", async () => {
		const cases: Array<[string, Schema.Top]> = [
			["/api/home", HomeView],
			["/api/games", GamesPage],
			[`/api/games/${encodeURIComponent("snes/A.sfc")}`, GameView],
			["/api/systems", Schema.Array(SystemView)],
			["/api/sources", Schema.Array(SourceView)],
			["/api/settings", SettingsView],
			["/api/status", EngineStatus],
		];
		for (const [path, schema] of cases) {
			const body = await call("GET", path);
			expect(() =>
				Schema.decodeUnknownSync(schema as never)(body),
			).not.toThrow();
		}
	});

	test("home lists what needs the person, a skipped game is a row with its reason", async () => {
		const home = Schema.decodeUnknownSync(HomeView)(
			await call("GET", "/api/home"),
		);
		expect(home.problems.map((p) => p.kind)).toEqual(["source", "access"]);
		const games = Schema.decodeUnknownSync(GamesPage)(
			await call("GET", "/api/games"),
		);
		expect(games.items.map((g) => [g.id, g.state, g.reason])).toEqual([
			["snes/A.sfc", "ready", null],
			["snes/B.sfc", "skipped", "no copy of snes9x on this host"],
		]);
		expect(games.items[0]?.source).toBe("folder:0");
	});
});

describe("a server's accounts are the host's profiles", () => {
	test("every other profile is listed; a sharer and a gone sign-in say so", async () => {
		const stub = stubDeps(
			{
				sources: [
					{
						kind: "romm",
						url: "https://romm.lan",
						token: "rmm_secret",
						accounts: { old: { token: "rmm_old", user: "ex" } },
					},
				],
			},
			[
				{ id: "own", display_name: "Owner", owner: true, shared: false },
				{ id: "mo", display_name: "mo", owner: false, shared: false },
				{ id: "kid", display_name: "Kid", owner: false, shared: true },
			],
		);
		const [, server] = Schema.decodeUnknownSync(Schema.Array(SourceView))(
			await call("GET", "/api/sources", undefined, stub),
		);
		const rows = server?.accounts.map((a) => [
			a.profile,
			a.name,
			a.shared,
			a.gone,
			a.signedIn,
		]);
		expect(rows).toEqual([
			["mo", "mo", false, false, false],
			["kid", "Kid", true, false, false],
			["old", "old", false, true, true],
		]);
	});
});

describe("a sign-in for a profile", () => {
	test("starts for someone the host lists who never played", async () => {
		const stub = stubDeps(undefined, [
			{ id: "own", display_name: "Owner", owner: true, shared: false },
			{ id: "mo", display_name: "Mo", owner: false, shared: false },
		]);
		const started: unknown[] = [];
		stub.deps.signIns = {
			...stub.deps.signIns,
			start: (_url: string, who?: unknown) =>
				Effect.sync(() => {
					started.push(who);
				}),
		} as unknown as typeof stub.deps.signIns;
		await call(
			"POST",
			"/api/sources/server:0/accounts/mo/sign-in",
			undefined,
			stub,
		);
		expect(started).toEqual([{ id: "mo", name: "Mo" }]);
	});
});

describe("actions change one thing", () => {
	test("hiding a game writes only that game's choice", async () => {
		const stub = stubDeps({
			platformLaunch: { snes: { emulator: "retroarch" } },
		});
		await call(
			"PATCH",
			`/api/games/${encodeURIComponent("snes/A.sfc")}`,
			{ hidden: true },
			stub,
		);
		expect(stub.file().gameOverrides).toEqual({
			"snes/A.sfc": { exclude: true },
		});
		expect(stub.file().platformLaunch).toEqual({
			snes: { emulator: "retroarch" },
		});
		await call(
			"PATCH",
			`/api/games/${encodeURIComponent("snes/A.sfc")}`,
			{ hidden: false },
			stub,
		);
		expect(stub.file().gameOverrides).toEqual({});
	});

	test("a folder is added and asked for; a server's token never comes back", async () => {
		const stub = stubDeps();
		await call(
			"POST",
			"/api/sources",
			{ kind: "folder", value: "/srv/roms" },
			stub,
		);
		expect(stub.file().roots?.at(-1)).toEqual({ dir: "/srv/roms" });
		expect(JSON.stringify(stub.asked)).toContain("/srv/roms");
		const text = JSON.stringify(
			await call("GET", "/api/sources", undefined, stub),
		);
		expect(text).not.toContain("rmm_secret");
		await call(
			"PATCH",
			"/api/sources/server:0",
			{ downloadFolder: "/dl", saves: false, allVersions: true },
			stub,
		);
		expect(stub.file().sources?.[0]).toMatchObject({
			downloadFolder: "/dl",
			saves: false,
			allVersions: true,
			token: "rmm_secret",
		});
	});

	test("a server's collections decode, and a choice is stored until it is cleared", async () => {
		const romm = Bun.serve({
			port: 0,
			hostname: "127.0.0.1",
			fetch: (req) =>
				new URL(req.url).pathname === "/api/collections"
					? Response.json([{ id: 7, name: "To finish", rom_count: 2 }])
					: Response.json([]),
		});
		try {
			const url = `http://127.0.0.1:${romm.port}`;
			const stub = stubDeps({ sources: [{ kind: "romm", url, token: "t" }] });
			const path = "/api/sources/server:0";
			const list = Schema.decodeUnknownSync(Schema.Array(CollectionView))(
				await call("GET", `${path}/collections`, undefined, stub),
			);
			expect(list).toEqual([
				{ kind: "collection", id: 7, name: "To finish", roms: 2 },
			]);
			const collections = [{ kind: "collection", id: 7, name: "To finish" }];
			await call("PATCH", path, { collections }, stub);
			expect(stub.file().sources?.[0]?.collections).toEqual([
				{ kind: "collection", id: 7, name: "To finish" },
			]);
			await call("PATCH", path, { collections: [] }, stub);
			expect(stub.file().sources?.[0]).toEqual({
				kind: "romm",
				url,
				token: "t",
			});
		} finally {
			await romm.stop(true);
		}
	});

	test("a system's emulator choice is the system's alone, and back to the host's best", async () => {
		const stub = stubDeps();
		await call(
			"PATCH",
			"/api/systems/snes",
			{ emulator: "snes9x" },
			stub,
		).catch(() => undefined);
		expect(stub.file().platformLaunch).toEqual({
			snes: { emulator: "snes9x" },
		});
		await call("PATCH", "/api/systems/snes", { emulator: null }, stub).catch(
			() => undefined,
		);
		expect(stub.file().platformLaunch).toEqual({});
	});
});
