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
import { Rom } from "../domain/romm/client.js";

export const CacheSchema = Schema.Struct({
	detect: Schema.optionalKey(
		Schema.Struct({
			at: Schema.Number,
			os: Os,
			emulators: Schema.Array(DetectedEmulator),
		}),
	),
	lastSync: Schema.optionalKey(LastSync),
	/**
	 * The host's id for each RomM title (`custom:<id>`) → our external id, from the last
	 * reconcile. A game event names the host's id, and only this says whose title it is.
	 */
	hostIds: Schema.optionalKey(Schema.Record(Schema.String, Schema.String)),
	/** The same for local titles no server lists: host id → `<platform>/<path>`. */
	localIds: Schema.optionalKey(Schema.Record(Schema.String, Schema.String)),
	/**
	 * Local titles a RomM server lists too, by our external id: the RomM title whose saves they
	 * share, and the folder they play from. Nothing is downloaded for these.
	 */
	links: Schema.optionalKey(
		Schema.Record(
			Schema.String,
			Schema.Struct({ remote: Schema.String, dir: Schema.String }),
		),
	),
	/**
	 * Per title (`romm/<server>/<id>`), per save file name: the hash both sides last agreed on
	 * and the server row it lives in — the anchor of the three-way sync.
	 */
	saveSync: Schema.optionalKey(
		Schema.Record(
			Schema.String,
			Schema.Record(
				Schema.String,
				Schema.Struct({
					hash: Schema.String,
					remoteId: Schema.Number,
					at: Schema.String,
				}),
			),
		),
	),
	/** The last list each RomM server gave, by server key: what a launch or an outage falls back to. */
	romm: Schema.optionalKey(
		Schema.Record(
			Schema.String,
			Schema.Struct({
				at: Schema.Number,
				base: Schema.String,
				roms: Schema.Array(Rom),
			}),
		),
	),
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
