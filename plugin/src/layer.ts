// The plugin's service graph over the kit base (HostClient | PluginInfo) — shared by the
// runner entry (index.ts) and the CLI so both run the exact same binder.
import type {
	ConfigParseError,
	ConfigPermissionError,
	HostClient,
	PluginInfo,
} from "@punktfunk/plugin-kit";
import { Layer } from "effect";
import { VhIpc } from "./ipc/index.js";
import { VhBinder } from "./services/binder.js";
import { VhConfig } from "./services/config.js";
import { VhJournal } from "./services/journal.js";

export type VhServices = VhConfig | VhJournal | VhIpc | VhBinder;

/**
 * A malformed or world-writable `config.json` fails the graph here rather than being
 * silently defaulted. That is deliberate: this file decides which USB devices get attached
 * to the host, so "carry on with defaults" is the wrong failure mode — the runner restarts
 * us with backoff and the operator sees the parse error in the journal (design §11).
 */
export const vhLayer: Layer.Layer<
	VhServices,
	ConfigParseError | ConfigPermissionError,
	HostClient | PluginInfo
> = VhBinder.layer.pipe(
	Layer.provideMerge(VhIpc.layer),
	Layer.provideMerge(Layer.mergeAll(VhConfig.layer, VhJournal.layer)),
);
