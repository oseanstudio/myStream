// The plugin's config service — the kit's ConfigService over the contract schema. Raw
// round-trip by construction: the file on disk is always the authored shape, and the kit
// refuses a group/world-writable file (this config decides which USB devices get attached
// to the host, so that refusal is load-bearing — design §11).
import {
	type ConfigService,
	makeConfigService,
	type PluginInfo,
} from "@punktfunk/plugin-kit";
import { VhConfigSchema } from "@virtualhere/contract";
import { Context, Layer } from "effect";

export class VhConfig extends Context.Service<
	VhConfig,
	ConfigService<typeof VhConfigSchema>
>()("virtualhere/VhConfig") {
	static readonly layer: Layer.Layer<VhConfig, never, PluginInfo> =
		Layer.effect(VhConfig)(makeConfigService({ schema: VhConfigSchema }));
}
