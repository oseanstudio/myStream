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
        [SerializationPropertyName("installDir")]
        public string InstallDir { get; set; }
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
