// The plugin's disposable derived state (cache.json), on the kit's CacheStore: art
// verdicts keyed by external_id, the last detection result, and the last-sync
// fingerprint. Corrupt/absent → empty; every mutation is write-through.
import {
	type CacheStore,
	makeCacheStore,
	type PluginInfo,
} from "@punktfunk/plugin-kit";
import { Artwork } from "@punktfunk/plugin-kit/wire";
import { DetectedEmulator, LastSync, Os } from "@rom-manager/contract";
import { Context, Effect, Layer, Schema } from "effect";

export const ArtVerdictSchema = Schema.Struct({
	art: Schema.NullOr(Artwork),
	provider: Schema.String,
	matcher: Schema.Number,
	// `optionalKey`, not required: a cache written before cover picking existed has the key ABSENT,
	// and requiring it would fail the whole decode and silently discard every art verdict on
	// upgrade — the trap this file's sibling schemas already document.
	identity: Schema.optionalKey(Schema.String),
});

/** What libretro-database could tell us about one title (see `meta/libretro-db.ts`). */
export const TitleMetaSchema = Schema.Struct({
	developer: Schema.optionalKey(Schema.String),
	publisher: Schema.optionalKey(Schema.String),
	genres: Schema.optionalKey(Schema.Array(Schema.String)),
	release_year: Schema.optionalKey(Schema.Number),
	players: Schema.optionalKey(Schema.Number),
});

export const MetaVerdictSchema = Schema.Struct({
	meta: Schema.NullOr(TitleMetaSchema),
	source: Schema.String,
	matcher: Schema.Number,
});

export const CacheSchema = Schema.Struct({
	art: Schema.Record(Schema.String, ArtVerdictSchema).pipe(
		Schema.withDecodingDefaultKey(Effect.succeed({}), {
			encodingStrategy: "passthrough",
		}),
	),
	meta: Schema.Record(Schema.String, MetaVerdictSchema).pipe(
		Schema.withDecodingDefaultKey(Effect.succeed({}), {
			encodingStrategy: "passthrough",
		}),
	),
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

export const emptyCache: Cache = { art: {}, meta: {} };

export class RomCache extends Context.Service<
	RomCache,
	CacheStore<typeof CacheSchema>
>()("rom-manager/RomCache") {
	static readonly layer: Layer.Layer<RomCache, never, PluginInfo> =
		Layer.effect(RomCache)(
			makeCacheStore({ schema: CacheSchema, empty: emptyCache }),
		);
}
