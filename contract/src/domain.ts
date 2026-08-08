// Domain DTOs shared by the plugin server and the UI — Schemas are the source of truth,
// the derived types keep the original domain names so the pure core reads unchanged.
//
// TRAP, measured (see plugin/test/wire.test.ts, which pins it): the HttpApi RESPONSE path
// serialises a present-but-`undefined` key as `null`, where the plain Schema encoder omits
// it. So a `Schema.optional(X)` field the server assembles as `{ k: undefined }` goes out
// as `"k":null` — which `X | undefined` then REFUSES when the client decodes it. It fails
// silently in the SSE feed (`sseAtom` drops schema-invalid frames, so the page just stops
// updating) and loudly in the typed AtomHttpApi client.
//
// The rule here: **nothing on this wire is `undefined`.** Server-assembled fields are
// `Schema.NullOr` with an explicit null; fields that also round-trip through cache.json use
// `Schema.optional(Schema.NullOr(...))` so an older cache (absent keys) still decodes while
// the wire's null is accepted too.
import { Schema } from "effect";

/** Absent | undefined | null on the way in, `null` on the way out — see the trap above. */
const nullish = <S extends Schema.Top>(schema: S) =>
	Schema.optional(Schema.NullOr(schema));

/** Host OS as the launch/quoting domain sees it (macOS hosts use the linux lane). */
export const Os = Schema.Literals(["linux", "windows"]);
export type Os = typeof Os.Type;

/** Default emulator + core for a platform (operator-overridable per platform / per game). */
export const DefaultLaunch = Schema.Struct({
	emulator: Schema.String,
	core: Schema.optionalKey(Schema.String),
	extraArgs: Schema.optionalKey(Schema.String),
});
export type DefaultLaunch = typeof DefaultLaunch.Type;

/**
 * How a title is SHAPED on disk when it is a **directory**, not a file.
 *
 * A PS3 game is a folder — `Demon's Souls [BLES00932]/PS3_GAME/USRDIR/EBOOT.BIN` — and the only
 * human-readable name in it is the folder's. The same is true of Wii U (`code/*.rpx`), PS Vita,
 * extracted Xbox 360, DOS and ScummVM. Extension matching cannot express any of that: it would emit
 * every loose file inside the game as its own entry, and name them after the wrong thing.
 *
 * Presence of this field is what makes a platform folder-shaped; `extensions` still applies
 * alongside it, because several of these systems ALSO ship single-file forms (Wii U `.wua`, Xbox 360
 * `.iso`). The folder pass runs first and prunes what it claims, so a game is never counted twice.
 */
export const FolderShape = Schema.Struct({
	/**
	 * Globs relative to a candidate directory. The first that matches makes that directory one game,
	 * and the matched file is the launch path (see {@link launch}). `*` stays within a path segment,
	 * `**` spans any depth — `PS3_GAME/USRDIR/EBOOT.BIN`, `code/*.rpx`, `default.xex`.
	 */
	markers: Schema.Array(Schema.String),
	/**
	 * What to hand the emulator: the matched marker file (default), or the game directory itself —
	 * DOSBox and ScummVM want the directory, RPCS3 and Cemu want the file.
	 */
	launch: Schema.optionalKey(Schema.Literals(["marker", "folder"])),
	/**
	 * How deep below the ROM root a game folder may sit. Bounds the walk on libraries where each
	 * game is itself a deep tree — the scan stops descending the moment a folder matches, so this
	 * only limits how far it looks for the match. Default 4.
	 */
	maxDepth: Schema.optionalKey(Schema.Number),
	/**
	 * Shallowest depth that may match, where the ROM root itself is 0. Default 0.
	 *
	 * Load-bearing for the "every subdirectory is a game" layouts (ScummVM, DOS collections), whose
	 * marker is simply `*` — any file. Without a floor of 1 the ROOT matches its own first loose
	 * file and the entire library collapses into one entry named after the root directory.
	 */
	minDepth: Schema.optionalKey(Schema.Number),
});
export type FolderShape = typeof FolderShape.Type;

/** A console platform: extension set, art key, default launch (design §5). */
export const Platform = Schema.Struct({
	id: Schema.String,
	name: Schema.String,
	/** Badge-length display name ("SNES", "PS2") — what library entries carry as their
	 * `platform`; falls back to `name` when absent. */
	shortName: Schema.optionalKey(Schema.String),
	extensions: Schema.Array(Schema.String),
	libretroSystem: Schema.optionalKey(Schema.String),
	defaultLaunch: DefaultLaunch,
	disc: Schema.optionalKey(Schema.Boolean),
	/** Present ⇒ titles on this platform are directories. See {@link FolderShape}. */
	folder: Schema.optionalKey(FolderShape),
});
export type Platform = typeof Platform.Type;

/** An emulator definition: per-OS detection, launch template, archive support. */
export const EmulatorDef = Schema.Struct({
	id: Schema.String,
	name: Schema.String,
	detect: Schema.Struct({
		linux: Schema.Array(Schema.String),
		windows: Schema.Array(Schema.String),
	}),
	coresDir: Schema.optionalKey(
		Schema.Struct({
			linux: Schema.Array(Schema.String),
			windows: Schema.Array(Schema.String),
		}),
	),
	template: Schema.String,
	supportsArchives: Schema.Boolean,
	contested: Schema.optionalKey(Schema.Boolean),
});
export type EmulatorDef = typeof EmulatorDef.Type;

/** A detected emulator install (UI's Emulators page + launch resolution). */
export const DetectedEmulator = Schema.Struct({
	id: Schema.String,
	name: Schema.String,
	template: Schema.String,
	supportsArchives: Schema.Boolean,
	// `nullish`, not plain NullOr: these also live in cache.json, and a cache written by
	// 0.3.1 has the keys ABSENT — requiring them would fail the whole cache decode and
	// silently discard every art verdict on upgrade.
	contested: nullish(Schema.Boolean),
	exeToken: Schema.String,
	exePath: nullish(Schema.String),
	appId: nullish(Schema.String),
	via: Schema.Literals(["path", "file", "flatpak"]),
	coresDir: nullish(Schema.String),
	cores: nullish(Schema.Array(Schema.String)),
});
export type DetectedEmulator = typeof DetectedEmulator.Type;

/** A candidate the compute rejected, with a human reason (Library page, CLI). */
export const Skipped = Schema.Struct({
	external_id: Schema.String,
	title: Schema.String,
	reason: Schema.String,
});
export type Skipped = typeof Skipped.Type;

/** A summary of one desired-state compute (Overview + Library pages). */
export const SyncReport = Schema.Struct({
	considered: Schema.Number,
	included: Schema.Number,
	skipped: Schema.Array(Skipped),
	excluded: Schema.Array(
		Schema.Struct({ external_id: Schema.String, title: Schema.String }),
	),
	warnings: Schema.Array(Schema.String),
	truncated: Schema.Number,
	perPlatform: Schema.Record(Schema.String, Schema.Number),
	overWarn: Schema.Boolean,
});
export type SyncReport = typeof SyncReport.Type;

export const LastSync = Schema.Struct({
	fingerprint: Schema.String,
	count: Schema.Number,
	at: Schema.Number,
});
export type LastSync = typeof LastSync.Type;

/** The engine status the Overview page renders and the SSE feed streams. */
export const EngineStatus = Schema.Struct({
	rootsConfigured: Schema.Number,
	os: Os,
	artProvider: Schema.NullOr(Schema.String),
	syncing: Schema.Boolean,
	// Assembled fresh by the engine on every read and never persisted, so these can be
	// strict: an explicit null on the wire, never an absent or undefined key.
	lastSync: Schema.NullOr(LastSync),
	lastReport: Schema.NullOr(SyncReport),
	detectedAt: Schema.NullOr(Schema.Number),
	paths: Schema.Struct({
		dir: Schema.String,
		config: Schema.String,
		cache: Schema.String,
	}),
});
export type EngineStatus = typeof EngineStatus.Type;
