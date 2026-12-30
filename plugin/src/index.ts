// The plugin entry — the default export the runner discovers. Everything is Effect inside
// definePluginKit's async-main boundary (see @punktfunk/plugin-kit): migrate, start the sync
// engine, serve the console UI, park until interruption.

import {
	definePluginKit,
	downloadReporter,
	HostClient,
	pluginStateDir,
	requestAccess,
	serveUi,
} from "@punktfunk/plugin-kit";
import { gameRoute } from "@rom-manager/contract";
import { Effect, Schema } from "effect";
import pkg from "../package.json" with { type: "json" };
import { baseUrl, type RommClient, serverKey } from "./domain/romm/client.js";
import { romLayer } from "./layer.js";
import { migrateConfigIds, migrateLegacyState } from "./migrate.js";
import { makeActivity } from "./services/activity.js";
import { makeApi } from "./services/api.js";
import { RomCache } from "./services/cache.js";
import { RomConfig } from "./services/config.js";
import { RomSync } from "./services/engine.js";
import { makeHostEmulators } from "./services/host.js";
import { makeInstall } from "./services/install.js";
import { localHold } from "./services/local.js";
import {
	accountOf,
	clientFor,
	externalIdOfApp,
	resolveRomm,
	rommHold,
	type Source,
} from "./services/romm.js";
import {
	type Profile,
	profileOf,
	pushSaves,
	type SaveDeps,
	seatProfile,
} from "./services/saves.js";
import {
	deviceName,
	makeSignIns,
	patchAccount,
	patchServer,
} from "./services/sources.js";

export const PLUGIN_NAME = "rom-manager";
export const UI_TITLE = "ROM Manager";
export const UI_ICON = "gamepad-2";

/** This plugin's tab on a library entry's page: its emulator and arguments, and what it did. */
const GameTab = Schema.Struct({
	emulator: Schema.optionalKey(Schema.String),
	extraArgs: Schema.optionalKey(Schema.String),
});

const plugin = definePluginKit({
	name: PLUGIN_NAME,
	version: pkg.version,
	layer: romLayer,
	main: Effect.gen(function* () {
		yield* migrateLegacyState(PLUGIN_NAME);
		yield* migrateConfigIds(PLUGIN_NAME);
		const sync = yield* RomSync;
		const config = yield* RomConfig;
		const cache = yield* RomCache;
		const host = yield* HostClient;
		const stateDir = pluginStateDir(PLUGIN_NAME);
		const activity = makeActivity(stateDir);
		const emulators = makeHostEmulators(host);

		// Headless sync first — the library reconciles even if the UI can't come up.
		yield* sync.engine.start;

		/** This host as one of the server's devices, per person, registered when first needed. */
		const deviceId = (
			source: Source,
			client: RommClient,
			profile?: Profile,
		) => {
			const known = accountOf(source, profile)?.deviceId;
			return known
				? Effect.succeed(known)
				: Effect.gen(function* () {
						const id = yield* Effect.tryPromise(() =>
							client.registerDevice(deviceName(profile), pkg.version),
						);
						const key = serverKey(baseUrl(source.url) ?? source.url);
						yield* (
							profile
								? patchAccount(config, key, profile.id, { deviceId: id })
								: patchServer(config, key, { deviceId: id })
						).pipe(Effect.ignore);
						return id;
					});
		};

		const saveDeps = (externalId: string, profile?: Profile) =>
			Effect.gen(function* () {
				const t = yield* resolveRomm(externalId, {
					config: config.load,
					cache,
				});
				if (!t)
					return yield* Effect.fail(
						new Error("This title isn't on a RomM server."),
					);
				const account = accountOf(t.source, profile);
				if (!account) {
					const who = profile?.name ?? "This host";
					return yield* Effect.fail(
						new Error(
							`${who} isn't signed in to RomM. Sign ${who} in under Sources.`,
						),
					);
				}
				const client = profile
					? clientFor({}, t.r.base, account.token)
					: t.client;
				const id = yield* deviceId(t.source, client, profile).pipe(
					Effect.mapError(
						(e) => new Error(`RomM didn't register this host — ${String(e)}`),
					),
				);
				return {
					host: emulators,
					client,
					deviceId: id,
					cache,
					stateDir,
					activity,
				} satisfies SaveDeps;
			}).pipe(
				Effect.mapError((e) => (e instanceof Error ? e : new Error(String(e)))),
			);

		/** A person seen playing on a seat of their own, kept for the Accounts list. */
		const remember = (p: Profile) =>
			cache
				.update((c) =>
					c.profiles?.[p.id] === p.name
						? c
						: { ...c, profiles: { ...c.profiles, [p.id]: p.name } },
				)
				.pipe(Effect.ignore);

		// The hold hears only the game; this event's copy carries `seat`. Every launch names its
		// profile, the owner's too, so `seat` alone says it plays on another seat.
		const launches = new Map<string, Profile | null>();
		const offLaunch = host.facade.events.on("game.launching", (ev) => {
			const p = profileOf(ev.game);
			if (!p) return;
			const seat = seatProfile(ev);
			launches.set(`${ev.game.app}|${p.id}`, seat ?? null);
			if (seat) void Effect.runPromise(remember(seat));
		});
		yield* Effect.addFinalizer(() => Effect.sync(offLaunch));

		/** The person a held launch plays as on another seat; the owner's (undefined) otherwise. */
		const launchProfile = (game: unknown) =>
			Effect.gen(function* () {
				const p = profileOf(game);
				if (!p) return undefined;
				const key = `${(game as { app?: unknown }).app}|${p.id}`;
				// The host emits the event before it holds; 2 s covers a slow stream.
				for (let i = 0; i < 20 && !launches.has(key); i++)
					yield* Effect.sleep("100 millis");
				const seen = launches.get(key);
				launches.delete(key);
				if (seen !== undefined) return seen ?? undefined;
				return (yield* cache.get).profiles?.[p.id] !== undefined
					? p
					: undefined;
			});

		// After the game: what the person's session changed goes up, with its play time.
		const off = host.facade.events.on("game.exited", (ev) => {
			void Effect.runPromise(
				Effect.gen(function* () {
					const profile = seatProfile(ev);
					if (profile) yield* remember(profile);
					const ids = (yield* cache.get).hostIds;
					const externalId = externalIdOfApp(ev.game.app, ids);
					if (!externalId) return;
					const deps = yield* saveDeps(externalId, profile);
					yield* pushSaves(externalId, deps, profile);
				}).pipe(Effect.ignore),
			).catch((e) => console.warn(`saves: ${String(e)}`));
		});
		yield* Effect.addFinalizer(() => Effect.sync(off));

		// A folder decision changes which entries the host keeps, and a sync whose payload did not
		// change sends nothing. Windows does not restart us on a grant, so send it again here.
		const resync = () =>
			void Effect.runPromise(sync.engine.sync("manual").pipe(Effect.ignore));
		const offAccess = host.facade.events.on("plugins.changed", (ev) => {
			if (ev.id !== PLUGIN_NAME) return;
			sync.forgetAnswers();
			resync();
		});
		yield* Effect.addFinalizer(() => Effect.sync(offAccess));

		// An emulator that came or went changes which games can start, and in what.
		const offEmulators = host.facade.events.on("emulators.changed", resync);
		yield* Effect.addFinalizer(() => Effect.sync(offEmulators));

		const requestWrite = (p: string) =>
			requestAccess([{ path: p, write: true }], "ROM Manager: downloads").pipe(
				Effect.provideService(HostClient, host),
			);
		const install = makeInstall({
			config: config.load,
			cache,
			registry: sync.registry,
			activity,
			reporter: yield* downloadReporter(PLUGIN_NAME),
			resync,
			requestWrite,
			folderOf: sync.folderOf,
		});

		const holdDeps = {
			config: config.load,
			cache,
			registry: sync.registry,
			host: emulators,
			activity,
			stateDir,
			deviceId,
			emulatorOf: sync.emulatorOf,
			folderOf: sync.folderOf,
		};

		const signIns = makeSignIns({ config, activity, version: pkg.version });

		/** Our external id behind a library id the console names. */
		const externalOf = (entryId: string) =>
			cache.get.pipe(
				Effect.map((c) => c.hostIds?.[entryId] ?? c.localIds?.[entryId]),
			);
		/** The game's sheet, which the console's tab links to. */
		const page = (entryId: string) =>
			externalOf(entryId).pipe(
				Effect.map((id) => (id ? gameRoute(id) : undefined)),
				Effect.orElseSucceed(() => undefined),
			);

		yield* serveUi({
			title: UI_TITLE,
			icon: UI_ICON,
			staticDir: new URL("./ui/", import.meta.url),
			api: makeApi({
				sync,
				config,
				cache,
				host,
				emulators,
				activity,
				signIns,
				saveDeps,
			}),
			install,
			game: {
				schema: GameTab,
				load: (entryId) =>
					Effect.gen(function* () {
						const id = yield* externalOf(entryId);
						if (!id) return undefined;
						const o = (yield* config.load).gameOverrides[id];
						return {
							...(o?.emulator ? { emulator: o.emulator } : {}),
							...(o?.extraArgs ? { extraArgs: o.extraArgs } : {}),
						};
					}).pipe(Effect.orElseSucceed(() => undefined)),
				save: (entryId, raw) =>
					Effect.gen(function* () {
						const value = raw as typeof GameTab.Type;
						const id = yield* externalOf(entryId);
						if (!id) return;
						const file = yield* config.loadRaw;
						const all = { ...(file?.gameOverrides ?? {}) };
						const cur = { ...(all[id] ?? {}) } as Record<string, unknown>;
						delete cur.emulator;
						delete cur.extraArgs;
						if (value.emulator) cur.emulator = value.emulator;
						if (value.extraArgs) cur.extraArgs = value.extraArgs;
						all[id] = cur as never;
						yield* config.saveRaw({ ...file, gameOverrides: all });
						yield* Effect.forkDetach(sync.engine.reconfigure);
					}),
				status: (entryId) =>
					Effect.gen(function* () {
						const id = yield* externalOf(entryId);
						if (!id) return [];
						const c = yield* cache.get;
						const lines = activity
							.list(undefined, 200)
							.filter((l) => l.game === id)
							.slice(0, 6)
							.map((l) => ({ level: l.level, text: l.text }));
						const conflicts = Object.values(c.conflicts ?? {}).filter(
							(x) => x.externalId === id,
						);
						return [
							...conflicts.map((x) => ({
								level: "warn" as const,
								text: `${x.profile ? `${x.profile.name}'s` : "Its"} ${x.kind === "card" ? "memory card" : "save"} ${x.slot} changed here and on the server — pick one in ROM Manager`,
							})),
							...lines,
						].slice(0, 8);
					}).pipe(Effect.orElseSucceed(() => [])),
				page,
			},
			// The host waits for a title's download itself; the hold readies firmware, add-ons and
			// the saves of whoever plays, and never fails the launch.
			holds: {
				"game.launching": (game) =>
					localHold(game.app, holdDeps).pipe(
						Effect.andThen(launchProfile(game)),
						Effect.flatMap((profile) => rommHold(game.app, holdDeps, profile)),
						Effect.catch((e) =>
							Effect.sync(() =>
								activity.add({
									level: "warn",
									text: `before the game: ${e.message}`,
								}),
							),
						),
					),
			},
			holdTimeoutMs: 120_000,
		}).pipe(
			Effect.catch((e) =>
				Effect.logWarning(
					`ui: could not serve the console surface (${e.cause}) — engine continues headless`,
				),
			),
		);

		yield* Effect.never;
	}),
});

export default plugin;
