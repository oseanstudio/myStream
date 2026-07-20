// The plugin's disposable derived state (cache.json), on the kit's CacheStore. Playnite's
// library IS the source of truth and lives one process away, so there is nothing to cache
// but the last reconcile fingerprint — an unchanged export then costs one read and no PUT.
// Corrupt/absent → empty; every mutation is write-through.
import { LastSync } from "@playnite/contract";
import {
	type CacheStore,
	makeCacheStore,
	type PluginInfo,
} from "@punktfunk/plugin-kit";
import { Context, Layer, Schema } from "effect";

export const CacheSchema = Schema.Struct({
	lastSync: Schema.optionalKey(LastSync),
});
export type Cache = typeof CacheSchema.Type;

export const emptyCache: Cache = {};

export class PlayniteCache extends Context.Service<
	PlayniteCache,
	CacheStore<typeof CacheSchema>
>()("playnite/PlayniteCache") {
	static readonly layer: Layer.Layer<PlayniteCache, never, PluginInfo> =
		Layer.effect(PlayniteCache)(
			makeCacheStore({ schema: CacheSchema, empty: emptyCache }),
		);
}
