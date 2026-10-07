// The config model. ONE schema: the Encoded side IS the authored file shape (RawConfig),
// the Type side is the fully-resolved shape the engine consumes (Config). Defaults live
// ONLY here (`withDecodingDefaultKey` + encodingStrategy "omit") — the kit's ConfigService
// persists the raw shape verbatim, so a UI save never bakes defaults into the file.
//
// Dropped vs 0.1.x: `ui.*` (the standalone password server is gone — console surface + CLI
// only) and `devEntry` (a dev flag has no place in the prod shape; `preview` shows the
// round-trip instead). Added: `gameOverrides`, the Library page's per-game include toggle.
// Stale keys in existing files are tolerated on decode and dropped by the next save.
import { Effect, Schema } from "effect";

const withDefault = <S extends Schema.Top>(schema: S, value: S["Encoded"]) =>
	schema.pipe(
		Schema.withDecodingDefaultKey(Effect.succeed(value), {
			encodingStrategy: "omit",
		}),
	);

/** When and how often we re-read the export and reconcile. */
export const SyncOptions = Schema.Struct({
	/** Interval poll in minutes — the safety net under the exporter-driven file watch. */
	pollMinutes: withDefault(Schema.Number, 5),
	/** Watch the ingest inbox and reconcile on change (the primary trigger). */
	watch: withDefault(Schema.Boolean, true),
	/** Debounce window for coalescing watch/poll-triggered re-reads (ms). */
	debounceMs: withDefault(Schema.Number, 1500),
	/**
	 * Tell the host which games are running, from Playnite's own start/stop events.
	 *
	 * On by default, and what makes a Playnite-launched game end its streaming session when the
	 * player quits it — the host cannot work that out for a title with no install directory or
	 * executable to recognize, which is every emulated and manually added game.
	 *
	 * The escape hatch exists because the host ACTS on this: if a report were ever wrong, the
	 * stream would end while a game was still up. Turning it off returns the host to recognizing
	 * games by their process signals alone, exactly as it did before this existed.
	 */
	reportRunning: withDefault(Schema.Boolean, true),
});
export type SyncOptions = typeof SyncOptions.Type;

/** Which Playnite games become library entries. */
export const FilterOptions = Schema.Struct({
	/** Only sync games Playnite marks installed. Off = include not-yet-installed titles. */
	installedOnly: withDefault(Schema.Boolean, true),
	/** Include games flagged Hidden in Playnite. */
	includeHidden: withDefault(Schema.Boolean, false),
	/** If non-empty, keep ONLY games whose source is in this list ("Steam", "GOG", …). */
	sources: withDefault(Schema.Array(Schema.String), []),
	/** Drop games whose source is in this list (applied after `sources`). */
	excludeSources: withDefault(Schema.Array(Schema.String), []),
	/** Drop games that have ANY of these Playnite categories / features / tags (case-insensitive).
	 *  Needs exporter 0.6.0+; an older exporter reports none, so these match nothing. */
	excludeCategories: withDefault(Schema.Array(Schema.String), []),
	excludeFeatures: withDefault(Schema.Array(Schema.String), []),
	excludeTags: withDefault(Schema.Array(Schema.String), []),
});
export type FilterOptions = typeof FilterOptions.Type;

/**
 * How cover art reaches the clients. Playnite art is local files on the host:
 * - `host` (default): send the local file PATH; the host serves the bytes through its art
 *   proxy (`/library/art/…`, like Steam art). The reconcile payload carries no image data,
 *   so this scales to a library of any size — the recommended mode.
 * - `dataurl`: inline each cover as a size-capped `data:` URL. Self-contained but does NOT
 *   scale — a large library blows past the host's reconcile body limit. Small libraries only.
 * - `off`: sync titles with no art.
 */
export const ArtMode = Schema.Literals(["host", "dataurl", "off"]);
export type ArtMode = typeof ArtMode.Type;

export const ArtOptions = Schema.Struct({
	mode: withDefault(ArtMode, "host"),
	/** Skip an image whose file is larger than this (bytes) — `dataurl` mode only. */
	maxBytes: withDefault(Schema.Number, 1_500_000),
	/** Also send the Playnite background as `hero` art (usually large — off by default). */
	includeBackground: withDefault(Schema.Boolean, false),
});
export type ArtOptions = typeof ArtOptions.Type;

/** A per-game override, keyed by the Playnite game Guid (the reconcile `external_id`). */
export const GameOverride = Schema.Struct({
	exclude: Schema.optionalKey(Schema.Boolean),
});
export type GameOverride = typeof GameOverride.Type;

export const PlayniteConfigSchema = Schema.Struct({
	/** Override the auto-detected Playnite data directory (`%APPDATA%\\Playnite`). Point it
	 *  at a portable install, or at the interactive user's profile when the runner runs as
	 *  a different user. The ingest inbox is still read FIRST. */
	playniteDir: Schema.optionalKey(Schema.String),
	sync: withDefault(SyncOptions, {}),
	filter: withDefault(FilterOptions, {}),
	art: withDefault(ArtOptions, {}),
	/**
	 * Publish a tile that opens Playnite's own Fullscreen UI (design D4) alongside the games. On
	 * by default: on a TV over a stream, Playnite's fullscreen mode is the thing you actually want
	 * to reach, and it costs one tile.
	 */
	launcher: withDefault(Schema.Boolean, true),
	gameOverrides: withDefault(Schema.Record(Schema.String, GameOverride), {}),
});

/** The fully-resolved config the engine consumes. */
export type Config = typeof PlayniteConfigSchema.Type;
/** The on-disk config as authored (all optional). */
export type RawConfig = typeof PlayniteConfigSchema.Encoded;

/**
 * Drop blank entries from `filter.sources` / `filter.excludeSources`, leaving the rest of the raw
 * config untouched (absent keys stay absent — the raw round-trip must not gain defaults).
 *
 * For the UI's save path. The console's list editor adds an empty row for the operator to type
 * into, which is the right way to edit a list and the wrong thing to persist: an empty string is not
 * "no filter", it is the source key of every game Playnite reports no source for, so one untyped row
 * saved alongside `"steam"` silently dropped every manual and standalone title. Stripped on SAVE
 * rather than on change, so a fresh row survives long enough to be typed in.
 */
export const withoutBlankSources = (raw: RawConfig): RawConfig => {
	const filter = raw.filter;
	if (!filter) return raw;
	const kept = (list: ReadonlyArray<string> | undefined) =>
		list?.filter((s) => s.trim().length > 0);
	const sources = kept(filter.sources);
	const excludeSources = kept(filter.excludeSources);
	const excludeCategories = kept(filter.excludeCategories);
	const excludeFeatures = kept(filter.excludeFeatures);
	const excludeTags = kept(filter.excludeTags);
	return {
		...raw,
		filter: {
			...filter,
			...(sources ? { sources } : {}),
			...(excludeSources ? { excludeSources } : {}),
			...(excludeCategories ? { excludeCategories } : {}),
			...(excludeFeatures ? { excludeFeatures } : {}),
			...(excludeTags ? { excludeTags } : {}),
		},
	};
};

/**
 * Resolve an authored raw config to the total shape (defaults filled). Throws on an
 * invalid shape — the sync path for tests and the UI; the server side uses the kit's
 * ConfigService (Effect + typed errors) instead.
 */
export const resolveConfig = (raw: unknown): Config =>
	Schema.decodeUnknownSync(PlayniteConfigSchema)(raw);
