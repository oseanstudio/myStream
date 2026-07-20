// The plugin's config service — the kit's ConfigService over the contract schema.
// Raw round-trip by construction: the file on disk is always the authored shape.
import { PlayniteConfigSchema } from "@playnite/contract";
import {
	type ConfigService,
	makeConfigService,
	type PluginInfo,
} from "@punktfunk/plugin-kit";
import { Context, Layer } from "effect";

export class PlayniteConfig extends Context.Service<
	PlayniteConfig,
	ConfigService<typeof PlayniteConfigSchema>
>()("playnite/PlayniteConfig") {
	static readonly layer: Layer.Layer<PlayniteConfig, never, PluginInfo> =
		Layer.effect(PlayniteConfig)(
			makeConfigService({ schema: PlayniteConfigSchema }),
		);
}
