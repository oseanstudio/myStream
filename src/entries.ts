// Each game's section, keyed by library entry id, in one file under the plugin's state dir.
// The console edits one entry at a time through the tab on the game's page.
import {
	type ConfigService,
	handedPath,
	makeConfigService,
	type PluginInfo,
} from "@punktfunk/plugin-kit";
import { Context, Effect, Layer, Schema } from "effect";

export const Section = Schema.Struct({
	enabled: Schema.Boolean.annotate({
		title: "Keep a slot per device",
		description:
			"Before a launch, put the launching device's copy of these files in place. After the game exits, save it and put the host's own back.",
	}),
	paths: Schema.Array(handedPath({ write: true })).annotate({
		title: "Files and folders",
		description:
			"The game's config or save locations, as absolute paths. On Windows, the full C:\\Users\\<you>\\… path.",
	}),
	splitByPreset: Schema.Boolean.annotate({
		title: "A slot per settings preset",
		description:
			"A device keeps a separate slot for each settings preset, like Docked and Handheld.",
	}),
});
export type Section = typeof Section.Type;

export const EMPTY: Section = {
	enabled: false,
	paths: [],
	splitByPreset: false,
};

export const EntriesSchema = Schema.Struct({
	entries: Schema.Record(Schema.String, Section).pipe(
		Schema.withDecodingDefaultKey(Effect.succeed({}), {
			encodingStrategy: "omit",
		}),
	),
});

export class Entries extends Context.Service<
	Entries,
	ConfigService<typeof EntriesSchema>
>()("game-slots/Entries") {
	static readonly layer: Layer.Layer<Entries, never, PluginInfo> = Layer.effect(
		Entries,
	)(makeConfigService({ schema: EntriesSchema, fileName: "entries.json" }));
}
