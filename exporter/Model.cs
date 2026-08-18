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
    }

    public class PlayniteInfo
    {
        [SerializationPropertyName("version")]
        public string Version { get; set; }

        [SerializationPropertyName("mode")]
        public string Mode { get; set; }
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
}
