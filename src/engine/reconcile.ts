// The pure core: turn a validated library export + the config into the declarative entry list the host
// reconcile expects, plus a report of what was included and why anything was skipped. No IO here (art
// is injected via `artFor`), so it's fully unit-testable.

import type { Config } from "../config.js";
import type { ExportedGame, LibraryExport } from "../export-schema.js";
import type { Artwork, ProviderEntryInput } from "../wire.js";

export interface SkippedGame {
	id: string;
	title: string;
	reason: string;
}

export interface SyncReport {
	/** ISO timestamp the exporter stamped on the source export. */
	generatedAt: string;
	/** Games in the export before filtering. */
	considered: number;
	/** Entries in the reconcile payload. */
	included: number;
	skipped: SkippedGame[];
	warnings: string[];
	/** Count of included entries per Playnite source ("Steam", "GOG", "(none)"…). */
	perSource: Record<string, number>;
}

/** Playnite ids are .NET Guids. Validate the shape before interpolating into a launch command — the
 *  id comes from our own exporter, but the guard is cheap and keeps the command line unambiguous. */
const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isGuid = (id: string): boolean => GUID.test(id);

/** The launch command for a Playnite game: hand the `playnite://` URI to Playnite so IT performs the
 *  real launch (any store or emulator, uniformly). The host runs `command` values via
 *  `cmd.exe /c <value>` in the interactive session, so `start "" "<uri>"` invokes the URI handler. */
export const launchCommand = (
	id: string,
	platform: NodeJS.Platform = process.platform,
): ProviderEntryInput["launch"] => {
	const uri = `playnite://playnite/start/${id}`;
	// Playnite is Windows-only; the Windows host is the supported target. `start ""` gives cmd a
	// (empty) window title so a quoted URI isn't mistaken for one.
	if (platform === "win32")
		return { kind: "command", value: `start "" "${uri}"` };
	// Best-effort elsewhere (Wine/portable): a desktop opener resolves the registered handler.
	return { kind: "command", value: `xdg-open "${uri}"` };
};

const sourceKey = (g: ExportedGame): string => g.source ?? "(none)";

export interface ComputeInput {
	exp: LibraryExport;
	config: Config;
	platform?: NodeJS.Platform;
	/** Art builder (IO lives in the engine; tests pass a stub). */
	artFor: (game: ExportedGame) => Artwork | undefined;
}

export interface ComputeResult {
	entries: ProviderEntryInput[];
	report: SyncReport;
}

/** In `dataurl` art mode only: warn above this many entries, since each inlined cover adds to the
 *  reconcile payload and a large library blows past the host's body limit (see README "Box art").
 *  `host` mode (the default) sends paths, not bytes, so it has no such ceiling. */
const WARN_ENTRIES = 3000;

export const computeEntries = ({
	exp,
	config,
	platform = process.platform,
	artFor,
}: ComputeInput): ComputeResult => {
	const { filter } = config;
	const includeSources = new Set(filter.sources.map((s) => s.toLowerCase()));
	const excludeSources = new Set(
		filter.excludeSources.map((s) => s.toLowerCase()),
	);

	const entries: ProviderEntryInput[] = [];
	const skipped: SkippedGame[] = [];
	const warnings: string[] = [];
	const perSource: Record<string, number> = {};

	for (const g of exp.games) {
		const title = (g.name ?? "").trim();
		const skip = (reason: string) =>
			skipped.push({ id: g.id, title: title || g.id, reason });

		if (!title) {
			skip("no title");
			continue;
		}
		if (!isGuid(g.id)) {
			skip("invalid game id");
			continue;
		}
		if (filter.installedOnly && !g.installed) {
			skip("not installed");
			continue;
		}
		if (!filter.includeHidden && g.hidden) {
			skip("hidden in Playnite");
			continue;
		}
		const src = (g.source ?? "").toLowerCase();
		if (includeSources.size > 0 && !includeSources.has(src)) {
			skip(`source "${g.source ?? "(none)"}" not in include list`);
			continue;
		}
		if (excludeSources.has(src)) {
			skip(`source "${g.source ?? "(none)"}" excluded`);
			continue;
		}

		const entry: ProviderEntryInput = {
			external_id: g.id,
			title,
			launch: launchCommand(g.id, platform),
		};
		const art = artFor(g);
		if (art) entry.art = art;
		entries.push(entry);
		const key = sourceKey(g);
		perSource[key] = (perSource[key] ?? 0) + 1;
	}

	// Stable order (by title) so the reconcile fingerprint is deterministic across reads.
	entries.sort((a, b) => a.title.localeCompare(b.title));

	if (config.art.mode === "dataurl" && entries.length > WARN_ENTRIES) {
		warnings.push(
			`${entries.length} entries with art.mode "dataurl" — inlined covers will exceed the host's reconcile body limit. Switch to art.mode "host" (the default), which serves covers by path.`,
		);
	}

	return {
		entries,
		report: {
			generatedAt: exp.generatedAt,
			considered: exp.games.length,
			included: entries.length,
			skipped,
			warnings,
			perSource,
		},
	};
};
