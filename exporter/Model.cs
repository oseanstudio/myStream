using System.Collections.Generic;
using Playnite.SDK.Data;

namespace PunktfunkSync
{
    // The on-disk contract with the Punktfunk `playnite` plugin. Keep these property names in lockstep
    // with `src/export-schema.ts` (ExportedGame / LibraryExport). Serialized via the Playnite SDK's
    // `Serialization.ToJson`, so `[SerializationPropertyName]` pins the JSON keys regardless of the
    // serializer's default casing.

    public class ExportedGame
    {
        // Playnite's stable game Guid ("d"-format, lowercase with dashes) — the reconcile external_id.
        [SerializationPropertyName("id")]
        public string Id { get; set; }

        [SerializationPropertyName("name")]
        public string Name { get; set; }

        [SerializationPropertyName("installed")]
        public bool Installed { get; set; }

        [SerializationPropertyName("hidden")]
        public bool Hidden { get; set; }

        // Library source name ("Steam", "GOG", "Epic", emulator name…) or null.
        [SerializationPropertyName("source")]
        public string Source { get; set; }

        [SerializationPropertyName("platforms")]
        public List<string> Platforms { get; set; }

        // ABSOLUTE paths on the host box (already resolved from Playnite's database-relative form), or
        // null. A remote (http) art URL is passed through verbatim.
        [SerializationPropertyName("cover")]
        public string Cover { get; set; }

        [SerializationPropertyName("background")]
        public string Background { get; set; }

        [SerializationPropertyName("icon")]
        public string Icon { get; set; }

        // Where the game is installed, absolute, or null when Playnite doesn't know (an uninstalled
        // game, or a library plugin that never sets it). Lets the host recognize the game's own
        // process once Playnite has handed off and exited — without it, quitting a Playnite-launched
        // game can't end the streaming session.
        //
        // Falls back to whatever else names a directory whose processes ARE this game: the play
        // action's Directory tracking path, and an emulated game's emulator install dir. Both mean
        // exactly what the host's `install_dir` hint means, and the field has only ever fed it.
        [SerializationPropertyName("installDir")]
        public string InstallDir { get; set; }

        // The executable Playnite starts for this game, absolute, or null. The sharpest signal there
        // is — it identifies the process itself rather than a directory it happens to live under —
        // and the only one available for a game with no install dir at all, which is the case that
        // left the host with nothing to watch. Resolved from the play action (a File action's path,
        // or the configured emulator's executable for an emulated one).
        [SerializationPropertyName("exe")]
        public string Exe { get; set; }

        // A process NAME to watch (`Hades.exe`), or null. Weakest of the three and last resort:
        // read from Playnite's own Process tracking, which is a person telling Playnite exactly how
        // to tell this game is running. Worth sending when nothing above resolved to a real path.
        [SerializationPropertyName("processName")]
        public string ProcessName { get; set; }

        // Playnite's own metadata, empty or null where it has none. Additive, so no Schema bump.
        [SerializationPropertyName("developers")]
        public List<string> Developers { get; set; }

        [SerializationPropertyName("publishers")]
        public List<string> Publishers { get; set; }

        [SerializationPropertyName("genres")]
        public List<string> Genres { get; set; }

        // By Playnite's names, such as "PEGI 12". Additive, so no Schema bump.
        [SerializationPropertyName("ageRatings")]
        public List<string> AgeRatings { get; set; }

        // Playnite's own organising fields, so the host can filter on them (e.g. exclude VR games).
        // Additive, so no Schema bump; an older exporter reports none.
        [SerializationPropertyName("categories")]
        public List<string> Categories { get; set; }

        [SerializationPropertyName("features")]
        public List<string> Features { get; set; }

        [SerializationPropertyName("tags")]
        public List<string> Tags { get; set; }

        [SerializationPropertyName("releaseYear")]
        public int? ReleaseYear { get; set; }

        // Plain text: Playnite stores HTML, and clients render this as text.
        [SerializationPropertyName("description")]
        public string Description { get; set; }
    }

    public class PlayniteInfo
    {
        [SerializationPropertyName("version")]
        public string Version { get; set; }

        [SerializationPropertyName("mode")]
        public string Mode { get; set; }

        // This extension's own version, so the host can say when Playnite runs an outdated one.
        [SerializationPropertyName("exporterVersion")]
        public string ExporterVersion { get; set; }
    }

    public class LibraryExport
    {
        [SerializationPropertyName("schema")]
        public int Schema { get; set; }

        [SerializationPropertyName("generatedAt")]
        public string GeneratedAt { get; set; }

        [SerializationPropertyName("playnite")]
        public PlayniteInfo Playnite { get; set; }

        [SerializationPropertyName("games")]
        public List<ExportedGame> Games { get; set; }
    }

    // ---------------------------------------------------------------------------------------
    // The RUNNING export — `punktfunk-running.json`, written beside the library one.
    //
    // Deliberately a SECOND document rather than a field on `ExportedGame`. Three reasons, and the
    // first two are the ones that matter: the library export is the whole catalogue (1000+ games is
    // ordinary), so rewriting it on every game start and stop would be absurd; and the plugin
    // fingerprints the library to decide whether to reconcile, so folding a per-second-changing
    // fact into it would turn every launch into a full library PUT. The third is compatibility — a
    // NEW FILE needs no `Schema` bump at all, so an older plugin simply never looks at it, where a
    // bumped library schema would be refused outright and cost the whole sync.

    public class RunningGame
    {
        // Playnite's stable game Guid ("d" format) — the same key `ExportedGame.Id` uses, which is
        // what lets the host map this to the library entry it already has.
        [SerializationPropertyName("id")]
        public string Id { get; set; }

        // The process Playnite started for it, or 0 when it has none: the SDK's own docs say the
        // pid "might not be valid for all started games depending on how the game was started".
        // The host treats it as a hint — it re-resolves the pid and pins it to its start time
        // before ever signalling it — so a wrong or recycled number costs nothing, while a right
        // one is what gives "End game" something to aim at for a title nothing else can find.
        [SerializationPropertyName("pid")]
        public int Pid { get; set; }
    }

    public class RunningExport
    {
        [SerializationPropertyName("schema")]
        public int Schema { get; set; }

        // Stamped on every write INCLUDING the heartbeat, which is the point of it: the reader
        // believes this document only while it is fresh, so a Playnite that died with a game
        // running stops being believed instead of pinning a streaming session open forever.
        [SerializationPropertyName("generatedAt")]
        public string GeneratedAt { get; set; }

        // Every game Playnite currently considers running. The COMPLETE set, not a delta — a
        // reader that missed a write converges on the next one.
        [SerializationPropertyName("running")]
        public List<RunningGame> Running { get; set; }
    }
}
