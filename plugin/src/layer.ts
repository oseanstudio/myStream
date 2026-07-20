// The plugin's service graph over the kit base (HostClient | PluginInfo) — shared by the
// runner entry (index.ts), the CLI, and the dev server so they all run the same engine.

import type { HostClient } from "@punktfunk/plugin-kit";
import { type PluginInfo, ProviderClient } from "@punktfunk/plugin-kit";
import { Layer } from "effect";
import { PlayniteCache } from "./services/cache.js";
import { PlayniteConfig } from "./services/config.js";
import { PlayniteSync } from "./services/engine.js";

export type PlayniteServices =
	| PlayniteConfig
	| PlayniteCache
	| PlayniteSync
	| ProviderClient;

export const playniteLayer: Layer.Layer<
	PlayniteServices,
	never,
	HostClient | PluginInfo
> = PlayniteSync.layer.pipe(
	Layer.provideMerge(
		Layer.mergeAll(
			PlayniteConfig.layer,
			PlayniteCache.layer,
			ProviderClient.layer,
		),
	),
);
