// The CROSS-PROCESS contract: the other half of this file is C#.
//
// The Playnite exporter (`exporter/`, a GenericPlugin) writes `punktfunk-library.json` in
// exactly this shape on every library change; this plugin decodes it. Keep it in lockstep
// with `exporter/Model.cs` — the `[SerializationPropertyName]` attributes there pin the
// JSON keys these Schemas read. Bump `SCHEMA` on any breaking change; the exporter stamps
// the version it wrote and the `schema` check below turns a too-new file into a decode
// error rather than a silent mis-read.
//
// Leniency is deliberate and asymmetric: every field except `id`, `schema` and `games` has
// a decoding default, so an exporter that predates (or postdates) a field addition still
// decodes. Per-GAME validity — a malformed Guid, a blank title — is NOT a decode failure:
// those become skip reasons in the pure core, so one bad row can never cost you the whole
// library.
import { Effect, Schema } from "effect";

/** The file the exporter writes (ingest inbox, and its own `ExtensionsData/<guid>/`). */
export const EXPORT_FILE = "punktfunk-library.json";

/** Schema version this reader understands. A newer major is refused (see `LibraryExport`).
 *
 *  ⚠ Adding an OPTIONAL field with a decoding default is not a breaking change and must not bump
 *  this. The check is `schema <= SCHEMA`, so an exporter that bumped would be refused outright by
 *  every already-installed plugin — turning an additive field into a total sync failure. `exe` and
 *  `processName` were added this way: a new exporter still decodes in an old plugin (excess keys
 *  are dropped), and a new plugin still decodes an old export (the defaults fill in). */
export const SCHEMA = 1;

const withDefault = <S extends Schema.Top>(schema: S, value: S["Encoded"]) =>
	schema.pipe(
		Schema.withDecodingDefaultKey(Effect.succeed(value), {
			encodingStrategy: "omit",
		}),
	);

/** One game as the Playnite exporter sees it. Art fields are ABSOLUTE local paths on the
 *  host box (resolved via `IPlayniteAPI.Database.GetFullFilePath`) — except a remote
 *  `http(s)` art URL, which the exporter passes through verbatim. */
export const ExportedGame = Schema.Struct({
	/** Playnite's stable game `Guid` ("d" format) — our reconcile `external_id`. */
	id: Schema.String,
	name: withDefault(Schema.String, ""),
	/** Whether Playnite considers the game installed (drives the `installedOnly` filter). */
	installed: withDefault(Schema.Boolean, false),
	/** Playnite's per-game "Hidden" flag. */
	hidden: withDefault(Schema.Boolean, false),
	/** The library source name ("Steam", "GOG", "Epic", emulator name, …) or null. */
	source: withDefault(Schema.NullOr(Schema.String), null),
	/** Platform display names ("PC (Windows)", "Nintendo Switch", …). */
	platforms: withDefault(Schema.Array(Schema.String), []),
	cover: withDefault(Schema.NullOr(Schema.String), null),
	background: withDefault(Schema.NullOr(Schema.String), null),
	icon: withDefault(Schema.NullOr(Schema.String), null),
	/** Absolute install directory on the host box, or null when Playnite doesn't know one.
	 *  Becomes the reconcile entry's `detect.install_dir`, which is how the host recognizes the
	 *  game's own process after Playnite has handed off and exited. Added after the initial
	 *  release, hence the default: an older exporter simply reports no install dirs, and the
	 *  entries behave exactly as they did before.
	 *
	 *  The exporter also fills this from Playnite's own Directory tracking path and from an
	 *  emulated game's emulator directory — both are the same claim (`processes under here are
	 *  this game`), and the field has only ever fed that hint. */
	installDir: withDefault(Schema.NullOr(Schema.String), null),
	/** Absolute path of the executable Playnite starts, or null. Sharper than `installDir` — it
	 *  names the process instead of a directory it sits under — and the only signal a game with no
	 *  install directory has. Becomes `detect.exe`. */
	exe: withDefault(Schema.NullOr(Schema.String), null),
	/** A process name to watch (`Hades.exe`), or null: Playnite's own Process tracking, or the
	 *  play action's file name when no path resolved. The weakest signal, and the last one
	 *  standing for a game that has no resolvable path at all. Becomes `detect.process_name`. */
	processName: withDefault(Schema.NullOr(Schema.String), null),
	/** Playnite's own metadata, added after the initial release like `exe` (see `SCHEMA`): an
	 *  older exporter reports none, and the entries carry no metadata. `description` is plain text. */
	developers: withDefault(Schema.Array(Schema.String), []),
	publishers: withDefault(Schema.Array(Schema.String), []),
	genres: withDefault(Schema.Array(Schema.String), []),
	/** Playnite's age ratings by name (`PEGI 12`). Added with exporter 0.8.0. */
	ageRatings: withDefault(Schema.Array(Schema.String), []),
	/** Playnite's categories / features / tags, for the host-side exclude filters. Added with
	 *  exporter 0.6.0; an older exporter reports none, so those filters simply match nothing. */
	categories: withDefault(Schema.Array(Schema.String), []),
	features: withDefault(Schema.Array(Schema.String), []),
	tags: withDefault(Schema.Array(Schema.String), []),
	releaseYear: withDefault(Schema.NullOr(Schema.Number), null),
	description: withDefault(Schema.NullOr(Schema.String), null),
});
export type ExportedGame = typeof ExportedGame.Type;

export const PlayniteInfo = Schema.Struct({
	version: withDefault(Schema.NullOr(Schema.String), null),
	/** "Desktop" | "Fullscreen" — informational. */
	mode: withDefault(Schema.NullOr(Schema.String), null),
	/** The exporter's own version. Exporters before 0.7.0 stamp none, which reads as outdated. */
	exporterVersion: withDefault(Schema.NullOr(Schema.String), null),
});
export type PlayniteInfo = typeof PlayniteInfo.Type;

/** The exporter released with this plugin (`exporter/extension.yaml`; a test keeps them equal). */
export const EXPORTER_VERSION = "0.8.0";

/** True when Playnite runs an exporter older than {@link EXPORTER_VERSION}, or one that stamps no
 *  version. Numeric per part, so 0.10.0 is newer than 0.9.0. */
export const exporterOutdated = (version: string | null): boolean => {
	if (version === null) return true;
	const parts = (v: string) =>
		v.split(".").map((n) => Number.parseInt(n, 10) || 0);
	const have = parts(version);
	const want = parts(EXPORTER_VERSION);
	for (let i = 0; i < want.length; i++) {
		const a = have[i] ?? 0;
		const b = want[i] ?? 0;
		if (a !== b) return a < b;
	}
	return false;
};

/** The whole export document. Decoding it IS the schema-version guard. */
export const LibraryExport = Schema.Struct({
	schema: Schema.Number.pipe(
		Schema.check(
			Schema.isLessThanOrEqualTo(SCHEMA, {
				description: `a punktfunk-library.json schema this plugin understands (≤ ${SCHEMA}) — a higher one means the Playnite exporter is newer than the plugin; update the plugin`,
			}),
		),
	),
	/** ISO-8601 timestamp the exporter stamped on this document. */
	generatedAt: withDefault(Schema.String, ""),
	playnite: withDefault(PlayniteInfo, {}),
	games: Schema.Array(ExportedGame),
});
export type LibraryExport = typeof LibraryExport.Type;
