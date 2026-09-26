// The plugin's disposable derived state (cache.json), on the kit's CacheStore: the last detection
// result and the last-sync fingerprint. Corrupt/absent → empty; every mutation is write-through.
// A cache written before covers moved out still decodes: its `art` and `meta` keys are ignored.
import {
	type CacheStore,
	makeCacheStore,
	type PluginInfo,
} from "@punktfunk/plugin-kit";
import { DetectedEmulator, LastSync, Os } from "@rom-manager/contract";
import { Context, Layer, Schema } from "effect";

export const CacheSchema = Schema.Struct({
	detect: Schema.optionalKey(
		Schema.Struct({
			at: Schema.Number,
			os: Os,
			emulators: Schema.Array(DetectedEmulator),
		}),
	),
	lastSync: Schema.optionalKey(LastSync),
});
export type Cache = typeof CacheSchema.Type;

export const emptyCache: Cache = {};

export class RomCache extends Context.Service<
	RomCache,
	CacheStore<typeof CacheSchema>
>()("rom-manager/RomCache") {
	static readonly layer: Layer.Layer<RomCache, never, PluginInfo> =
		Layer.effect(RomCache)(
			makeCacheStore({ schema: CacheSchema, empty: emptyCache }),
		);
}
