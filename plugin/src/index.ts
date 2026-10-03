// The plugin entry — the default export the runner discovers. Everything is Effect
// inside definePluginKit's async-main boundary (see @punktfunk/plugin-kit): migrate,
// start the sync engine, serve the console UI, park until interruption.

import * as os from "node:os";
import {
	definePluginKit,
	downloadReporter,
	HostClient,
	pluginStateDir,
	requestAccess,
	serveUi,
} from "@punktfunk/plugin-kit";
import { Effect } from "effect";
import pkg from "../package.json" with { type: "json" };
import { currentOs } from "./domain/quote.js";
import { romLayer } from "./layer.js";
import { migrateLegacyState } from "./migrate.js";
import { makeApi } from "./services/api.js";
import { RomCache } from "./services/cache.js";
import { RomConfig } from "./services/config.js";
import { RomSync } from "./services/engine.js";
import { makeInstall } from "./services/install.js";
import {
	type PreparedCopy,
	type PrepareHost,
	prepareLocal,
} from "./services/prepare.js";
import { externalIdOfApp, rommHold } from "./services/romm.js";
import { pushAfterExit } from "./services/saves.js";

export const PLUGIN_NAME = "rom-manager";
export const UI_TITLE = "ROM Manager";
export const UI_ICON = "gamepad-2";

const plugin = definePluginKit({
	name: PLUGIN_NAME,
	version: pkg.version,
	layer: romLayer,
	main: Effect.gen(function* () {
		yield* migrateLegacyState(PLUGIN_NAME);
		const sync = yield* RomSync;
		const config = yield* RomConfig;
		const cache = yield* RomCache;
		const host = yield* HostClient;

		// Headless sync first — the library reconciles even if the UI can't come up.
		yield* sync.engine.start;

		// Save sync around a RomM title's session: pulled in the launch hold, pushed at exit.
		const saves = {
			detect: sync.detect(false),
			env: {
				os: currentOs(),
				home: os.homedir(),
				...(process.env.APPDATA ? { appData: process.env.APPDATA } : {}),
			},
		};
		const off = host.facade.events.on("game.exited", (ev) => {
			void Effect.runPromise(
				Effect.gen(function* () {
					const ids = (yield* cache.get).hostIds;
					const externalId = externalIdOfApp(ev.game.app, ids);
					if (externalId) yield* pushAfterExit(externalId, { cache });
				}),
			).catch((e) => console.warn(`saves: ${String(e)}`));
		});
		yield* Effect.addFinalizer(() => Effect.sync(off));

		// The host makes the emulator ready: first-run answers, and firmware we staged.
		const prepare: PrepareHost = (emulator, body) =>
			host
				.request(
					"POST",
					`/emulators/${encodeURIComponent(emulator)}/prepare`,
					body,
				)
				.pipe(
					Effect.map((v) => (Array.isArray(v) ? (v as PreparedCopy[]) : [])),
				);

		const requestWrite = (p: string) =>
			requestAccess([{ path: p, write: true }], "ROM Manager: downloads").pipe(
				Effect.provideService(HostClient, host),
			);
		// A RomM title installs on the host's ask; on a host that predates installs the reporter
		// goes quiet and the launch hold downloads, as before.
		const install = makeInstall({
			config: config.load,
			cache,
			reporter: yield* downloadReporter(PLUGIN_NAME),
			resync: () => {
				void Effect.runPromise(sync.engine.sync("manual").pipe(Effect.ignore));
			},
			requestWrite,
		});

		yield* serveUi({
			title: UI_TITLE,
			icon: UI_ICON,
			staticDir: new URL("./ui/", import.meta.url),
			api: makeApi({ sync, config, cache, host }),
			install,
			// Every launch gets its emulator ready; a RomM title's files download while the host
			// holds its first launch.
			holds: {
				"game.launching": (game) =>
					prepareLocal(game.app, { config: config.load, cache, prepare }).pipe(
						Effect.andThen(
							rommHold(game.app, {
								config: config.load,
								cache,
								saves,
								prepare,
								stateDir: pluginStateDir(PLUGIN_NAME),
								requestWrite: (p) =>
									requestAccess(
										[{ path: p, write: true }],
										"ROM Manager: saves",
									).pipe(
										Effect.provideService(HostClient, host),
										Effect.map((rows) =>
											rows.some((r) => r.outcome === "granted"),
										),
									),
							}),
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
