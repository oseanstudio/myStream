// One schema: its Encoded side is `config.json` as authored, its Type side is what the limiter
// consumes. Defaults live only here (omitted on encode), so a save never bakes them in.
import {
	type ConfigService,
	makeConfigService,
	type PluginInfo,
} from "@punktfunk/plugin-kit";
import { Context, Effect, Layer, Schema } from "effect";

const withDefault = <S extends Schema.Top>(schema: S, value: S["Encoded"]) =>
	schema.pipe(
		Schema.withDecodingDefaultKey(Effect.succeed(value), {
			encodingStrategy: "omit",
		}),
	);

/** Where RTSS's installer puts it. */
export const DEFAULT_INSTALL_DIR =
	"C:\\Program Files (x86)\\RivaTuner Statistics Server";

export const RtssConfigSchema = Schema.Struct({
	enabled: withDefault(Schema.Boolean, true),
	/** Added to the negotiated refresh: `-1` caps a 60 Hz stream at 59. Fractions allowed. */
	offset: withDefault(Schema.Number, 0),
	installDir: withDefault(Schema.String, DEFAULT_INSTALL_DIR),
});
export type Config = typeof RtssConfigSchema.Type;

export class RtssConfig extends Context.Service<
	RtssConfig,
	ConfigService<typeof RtssConfigSchema>
>()("rtss/Config") {
	static readonly layer: Layer.Layer<RtssConfig, never, PluginInfo> =
		Layer.effect(RtssConfig)(makeConfigService({ schema: RtssConfigSchema }));
}
