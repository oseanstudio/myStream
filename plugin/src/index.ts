// The plugin entry — the default export the runner discovers. Everything is Effect
// inside definePluginKit's async-main boundary (see @punktfunk/plugin-kit): migrate,
// start the sync engine, serve the console UI, park until interruption.
import { definePluginKit, serveUi } from "@punktfunk/plugin-kit";
import { Effect } from "effect";
import pkg from "../package.json" with { type: "json" };
import { romLayer } from "./layer.js";
import { migrateLegacyState } from "./migrate.js";
import { makeApi } from "./services/api.js";
import { RomCache } from "./services/cache.js";
import { RomConfig } from "./services/config.js";
import { RomSync } from "./services/engine.js";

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

		// Headless sync first — the library reconciles even if the UI can't come up.
		yield* sync.engine.start;

		yield* serveUi({
			title: UI_TITLE,
			icon: UI_ICON,
			staticDir: new URL("./ui/", import.meta.url),
			api: makeApi({ sync, config, cache }),
			// Our entries publish `launch: {kind: "plugin"}` and carry nothing executable; this is
			// where the host comes to ask what to actually run for one of them.
			launch: sync.resolveLaunch,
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
