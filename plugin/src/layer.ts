// The plugin's service graph over the kit base (HostClient | PluginInfo) — shared by the
// runner entry (index.ts), the CLI, and the dev server so they all run the same engine.

import type { HostClient } from "@punktfunk/plugin-kit";
import { type PluginInfo, ProviderClient } from "@punktfunk/plugin-kit";
import { Layer } from "effect";
import { RomCache } from "./services/cache.js";
import { RomConfig } from "./services/config.js";
import { RomSync } from "./services/engine.js";

export type RomServices = RomConfig | RomCache | RomSync | ProviderClient;

export const romLayer: Layer.Layer<
	RomServices,
	never,
	HostClient | PluginInfo
> = RomSync.layer.pipe(
	Layer.provideMerge(
		Layer.mergeAll(RomConfig.layer, RomCache.layer, ProviderClient.layer),
	),
);
