// The plugin's derived state (cache.json), on the kit's CacheStore: id maps, the last list of each
// server, save anchors and conflicts. Corrupt/absent → empty; every mutation is write-through.
// Keys an older version wrote (`detect`, `saveSync`) decode and are ignored.
import {
	type CacheStore,
	makeCacheStore,
	type PluginInfo,
} from "@punktfunk/plugin-kit";
import { LastSync } from "@rom-manager/contract";
import { Context, Layer, Schema } from "effect";
import { Rom } from "../domain/romm/client.js";

const Anchor = Schema.Struct({
	stamp: Schema.String,
	at: Schema.String,
	md5: Schema.String,
});

/** A save both sides changed: kept apart until the person picks one. */
export const Conflict = Schema.Struct({
	/** `<save key>|<slot>`: the external id, behind `<profile id>/` for a seat's. */
	id: Schema.String,
	externalId: Schema.String,
	title: Schema.String,
	slot: Schema.String,
	emulator: Schema.String,
	platform: Schema.String,
	romId: Schema.Number,
	server: Schema.String,
	game: Schema.optional(Schema.String),
	/** `save` or `card`. */
	kind: Schema.Literals(["save", "card"]),
	serverAt: Schema.optional(Schema.String),
	localAt: Schema.optional(Schema.String),
	at: Schema.Number,
	/** The person on another seat whose save it is; absent for the owner's. */
	profile: Schema.optional(
		Schema.Struct({ id: Schema.String, name: Schema.String }),
	),
});
export type Conflict = typeof Conflict.Type;

export const CacheSchema = Schema.Struct({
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
	 * Per RomM title, per slot: what this host and the server last agreed on. A seat's keys are
	 * `<profile id>/` before the external id; this one, the md5s and the card anchors alike.
	 */
	saveAnchors: Schema.optionalKey(
		Schema.Record(Schema.String, Schema.Record(Schema.String, Anchor)),
	),
	/** A unit's MD5 by `<emulator>/<name>@<stamp>`: an unchanged save is not packed again. */
	md5s: Schema.optionalKey(Schema.Record(Schema.String, Schema.String)),
	/** Shared memory cards by `<server>/<emulator>/<name>`: the version last synced. */
	cardAnchors: Schema.optionalKey(
		Schema.Record(
			Schema.String,
			Schema.Struct({ version: Schema.Number, stamp: Schema.String }),
		),
	),
	conflicts: Schema.optionalKey(Schema.Record(Schema.String, Conflict)),
	/** RomM titles whose saves from before slots were taken into slots. */
	adopted: Schema.optionalKey(Schema.Record(Schema.String, Schema.Boolean)),
	/**
	 * The people seen playing on a seat of their own, profile id → name: the Accounts list. The
	 * plugin lane can't list the host's profiles, so a game event names them.
	 */
	profiles: Schema.optionalKey(Schema.Record(Schema.String, Schema.String)),
	/** Update and DLC files beside each local folder game, by external id. */
	localAddons: Schema.optionalKey(
		Schema.Record(
			Schema.String,
			Schema.Struct({
				update: Schema.optional(Schema.Array(Schema.String)),
				dlc: Schema.optional(Schema.Array(Schema.String)),
			}),
		),
	),
	/** Each root's titles from its last scan, by folder: what a root that can't be read lists. */
	listings: Schema.optionalKey(
		Schema.Record(
			Schema.String,
			Schema.Array(
				Schema.Struct({
					platform: Schema.String,
					rootDir: Schema.String,
					absPath: Schema.String,
					relPath: Schema.String,
					ext: Schema.String,
					stem: Schema.String,
					isArchive: Schema.Boolean,
					isFolder: Schema.Boolean,
					gameDir: Schema.String,
				}),
			),
		),
	),
	/** Add-ons installed into an emulator, by `<emulator>/<file path>@<size>`. */
	addons: Schema.optionalKey(Schema.Record(Schema.String, Schema.Number)),
	/** The last list each RomM server gave, by server key: what a launch or an outage falls back to. */
	romm: Schema.optionalKey(
		Schema.Record(
			Schema.String,
			Schema.Struct({
				at: Schema.Number,
				base: Schema.String,
				roms: Schema.Array(Rom),
				/** The collections it was taken from (`choiceOf`); absent for the whole library. */
				choice: Schema.optional(Schema.String),
				/** RomM's version, from its heartbeat. */
				version: Schema.optional(Schema.String),
				/** The last failure, when the last try failed. */
				error: Schema.optional(Schema.String),
				failedAt: Schema.optional(Schema.Number),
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
