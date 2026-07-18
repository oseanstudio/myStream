// The contract between the two halves of this plugin. The C# Playnite exporter (see `exporter/`)
// writes a `punktfunk-library.json` in this exact shape into its Playnite plugin-data directory on
// every library change; this TypeScript plugin reads it and reconciles it into the host library.
//
// Keep this in lockstep with `exporter/PunktfunkSyncPlugin.cs` — the C# `LibraryExport`/`ExportedGame`
// DTOs serialise to these property names. Bump `SCHEMA` on any breaking change and gate on it in the
// reader; the exporter stamps the version it wrote.

/** The file the exporter writes (inside `…/Playnite/ExtensionsData/<pluginId>/`). */
export const EXPORT_FILE = "punktfunk-library.json";

/** Schema version this reader understands. The exporter stamps `schema`; a newer major is refused. */
export const SCHEMA = 1;

/** One game as the Playnite exporter sees it. Art fields are ABSOLUTE paths on the host box (already
 *  resolved from Playnite's database-relative form via `IPlayniteAPI.Database.GetFullFilePath`). */
export interface ExportedGame {
	/** Playnite's stable game `Guid` (lowercase, no braces) — our reconcile `external_id`. */
	id: string;
	name: string;
	/** Whether Playnite considers the game installed (drives the default `installedOnly` filter). */
	installed: boolean;
	/** Playnite's per-game "Hidden" flag. */
	hidden: boolean;
	/** The library source name ("Steam", "GOG", "Epic", "Xbox", emulator name, …) or null. */
	source: string | null;
	/** Platform display names ("PC (Windows)", "Nintendo Switch", …). */
	platforms: string[];
	/** Absolute path to the cover image, or null. */
	cover: string | null;
	/** Absolute path to the background image, or null. */
	background: string | null;
	/** Absolute path to the icon, or null. */
	icon: string | null;
}

/** The whole export document. */
export interface LibraryExport {
	schema: number;
	/** ISO-8601 timestamp the exporter wrote this. */
	generatedAt: string;
	playnite: {
		version: string | null;
		/** "Desktop" | "Fullscreen" — informational. */
		mode: string | null;
	};
	games: ExportedGame[];
}

/** A cheap structural check — enough to reject a truncated/foreign file before we trust it. */
export const isLibraryExport = (v: unknown): v is LibraryExport => {
	if (typeof v !== "object" || v === null) return false;
	const o = v as Record<string, unknown>;
	return typeof o.schema === "number" && Array.isArray(o.games);
};
