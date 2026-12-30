// The config model. ONE schema: the Encoded side IS the authored file shape (RawConfig),
// the Type side is the fully-resolved shape the engine consumes (Config). Defaults live
// ONLY here (`withDecodingDefaultKey` + encodingStrategy "omit") — the kit's ConfigService
// persists the raw shape verbatim, so a UI save never bakes defaults into the file.
//
// Dropped vs 0.2.x: `ui.*` (the standalone password server is gone — console surface +
// CLI only) and `devEntry` (dev flag out of the prod shape; use `preview` instead).
// Stale keys in existing files are tolerated on decode and dropped by the next save.
import { Effect, Schema } from "effect";
import { EmulatorDef, Platform } from "./domain.js";

const withDefault = <S extends Schema.Top>(schema: S, value: S["Encoded"]) =>
	schema.pipe(
		Schema.withDecodingDefaultKey(Effect.succeed(value), {
			encodingStrategy: "omit",
		}),
	);

/**
 * A folder of games. With `platform`, every game in it is that system's; without, it is a library
 * folder whose subfolders are named for their systems (`psx`, `gc`, `snes`), as RomM and ES-DE lay
 * them out, with `bios/<system>` beside them for firmware.
 */
export const RomRoot = Schema.Struct({
	dir: Schema.String,
	platform: Schema.optionalKey(Schema.String),
	excludes: Schema.optionalKey(Schema.Array(Schema.String)),
});
export type RomRoot = typeof RomRoot.Type;

/** A per-platform launch override — replaces the platform's built-in default. */
export const PlatformLaunch = Schema.Struct({
	emulator: Schema.String,
	core: Schema.optionalKey(Schema.String),
	extraArgs: Schema.optionalKey(Schema.String),
});
export type PlatformLaunch = typeof PlatformLaunch.Type;

/** A per-game override, keyed by `external_id` (`snes/Chrono Trigger (USA).sfc`). */
export const GameOverride = Schema.Struct({
	exclude: Schema.optionalKey(Schema.Boolean),
	emulator: Schema.optionalKey(Schema.String),
	core: Schema.optionalKey(Schema.String),
	extraArgs: Schema.optionalKey(Schema.String),
	/** The displayed title. */
	title: Schema.optionalKey(Schema.String),
	/** A portrait URL pasted in by hand: the entry's own cover, which no source replaces. */
	art: Schema.optionalKey(Schema.String),
	/**
	 * A SteamGridDB game picked here before covers moved out (`"steamgriddb:5407"`). Sent as
	 * `ids.sgdb`, so the SteamGridDB source keeps the pick.
	 */
	artGameId: Schema.optionalKey(Schema.String),
});
export type GameOverride = typeof GameOverride.Type;

export const SyncOptions = Schema.Struct({
	/** Interval poll in minutes (watchers are unreliable on SMB/NFS — poll is primary). */
	pollMinutes: withDefault(Schema.Number, 15),
	watch: withDefault(Schema.Boolean, true),
	debounceMs: withDefault(Schema.Number, 2000),
	/** Platform ids to region-dedupe ("one entry per title", design §5). */
	dedupeRegions: withDefault(Schema.Array(Schema.String), []),
	regionPriority: withDefault(Schema.Array(Schema.String), [
		"USA",
		"World",
		"Europe",
		"Japan",
	]),
	warnEntries: withDefault(Schema.Number, 8000),
	/**
	 * Titles listed at most. The host takes 64 MiB in one reconcile, and an entry with its
	 * description and art is about 2.4 KB at the 95th percentile.
	 */
	maxEntries: withDefault(Schema.Number, 20_000),
});
export type SyncOptions = typeof SyncOptions.Type;

/** A RomM collection a server's list is taken from: one a person filled, or a smart one. */
export const RommCollection = Schema.Struct({
	kind: Schema.Literals(["collection", "smart"]),
	id: Schema.Number,
	/** Its name when it was chosen, to say which one is gone. */
	name: Schema.optionalKey(Schema.String),
});
export type RommCollection = typeof RommCollection.Type;

/**
 * A RomM server whose library is listed beside the local roots. A title's files download into
 * `downloadFolder` on its first launch (design: sources seam); nothing is listed until it is set.
 */
export const RommSource = Schema.Struct({
	kind: Schema.Literal("romm"),
	/** `https://romm.example.lan` */
	url: Schema.String,
	/**
	 * The token the device sign-in brought, or a client API token (`rmm_…`) pasted in. Never sent
	 * to the page.
	 */
	token: Schema.String,
	downloadFolder: Schema.optionalKey(Schema.String),
	/**
	 * The server's library on this host, local or a mounted share: the folder holding its
	 * platform folders. A title found there plays in place; the rest download.
	 */
	libraryFolder: Schema.optionalKey(Schema.String),
	enabled: withDefault(Schema.Boolean, true),
	/** Keep a game's saves on the server: pulled before it starts, pushed when it exits. */
	saves: withDefault(Schema.Boolean, true),
	/**
	 * List each version of a game (another region, another revision) as RomM holds it. Off lists a
	 * game once, as the version RomM names its main one.
	 */
	allVersions: withDefault(Schema.Boolean, false),
	/** List only what these collections hold; empty is the whole library. */
	collections: withDefault(Schema.Array(RommCollection), []),
	/** This host as one of the server's devices: what its saves are synced as. */
	deviceId: Schema.optionalKey(Schema.String),
	/** The account the sign-in was approved by, for the page to name. */
	user: Schema.optionalKey(Schema.String),
	/**
	 * A RomM account per person who plays on a seat of their own, by profile id: that seat's saves
	 * sync as them. The source's own token is the owner's. Never sent to the page.
	 */
	accounts: Schema.optionalKey(
		Schema.Record(
			Schema.String,
			Schema.Struct({
				token: Schema.String,
				deviceId: Schema.optionalKey(Schema.String),
				user: Schema.optionalKey(Schema.String),
			}),
		),
	),
});
export type RommSource = typeof RommSource.Type;

export const RomConfigSchema = Schema.Struct({
	roots: withDefault(Schema.Array(RomRoot), []),
	/** Libraries beyond the local roots. */
	sources: withDefault(Schema.Array(RommSource), []),
	platformLaunch: withDefault(Schema.Record(Schema.String, PlatformLaunch), {}),
	gameOverrides: withDefault(Schema.Record(Schema.String, GameOverride), {}),
	/** Operator-added / overriding platform defs (merged over built-ins by id). */
	platforms: Schema.optionalKey(Schema.Array(Platform)),
	/** Operator-added / overriding emulator defs (merged over built-ins by id). */
	emulators: Schema.optionalKey(Schema.Array(EmulatorDef)),
	sync: withDefault(SyncOptions, {}),
});

/** The fully-resolved config the engine consumes. */
export type Config = typeof RomConfigSchema.Type;
/** The on-disk config as authored (all optional). */
export type RawConfig = typeof RomConfigSchema.Encoded;

/**
 * Resolve an authored raw config to the total shape (defaults filled). Throws on an
 * invalid shape — the sync path for tests and the UI; the server side uses the kit's
 * ConfigService (Effect + typed errors) instead.
 */
export const resolveConfig = (raw: unknown): Config =>
	Schema.decodeUnknownSync(RomConfigSchema)(raw);
