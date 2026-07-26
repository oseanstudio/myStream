// The pure core: turn a decoded library export + the config into the declarative entry
// list the host reconcile expects, plus a report of what was included and why anything was
// skipped. No IO here (art is injected via `artFor`), so it is fully unit-testable.

import type {
	Config,
	ExportedGame,
	LibraryExport,
	SyncReport,
} from "@playnite/contract";
import type { Artwork, ProviderEntry } from "@punktfunk/plugin-kit/wire";

/** Playnite ids are .NET Guids. Validate the shape before interpolating into a launch
 *  command — the id comes from our own exporter, but the guard is cheap and keeps the
 *  command line unambiguous. */
const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isGuid = (id: string): boolean => GUID.test(id);

/** The launch command for a Playnite game: hand the `playnite://` URI to Playnite so IT
 *  performs the real launch (any store or emulator, uniformly). The host runs `command`
 *  values via `cmd.exe /c <value>` in the interactive session, so `start "" "<uri>"`
 *  invokes the URI handler. */
export const launchCommand = (
	id: string,
	platform: NodeJS.Platform = process.platform,
): ProviderEntry["launch"] => {
	const uri = `playnite://playnite/start/${id}`;
	// Playnite is Windows-only; the Windows host is the supported target. `start ""` gives
	// cmd an (empty) window title so a quoted URI isn't mistaken for one.
	if (platform === "win32") {
		return { kind: "command", value: `start "" "${uri}"` };
	}
	// Best-effort elsewhere (Wine/portable): a desktop opener resolves the handler.
	return { kind: "command", value: `xdg-open "${uri}"` };
};

const sourceKey = (g: ExportedGame): string => g.source ?? "(none)";

export interface ComputeInput {
	readonly exp: LibraryExport;
	readonly config: Config;
	readonly platform?: NodeJS.Platform;
	/** Art builder (IO lives in the engine; tests pass a stub). */
	readonly artFor: (game: ExportedGame) => Artwork | undefined;
}

export interface ComputeResult {
	readonly entries: ProviderEntry[];
	readonly report: SyncReport;
}

/** In `dataurl` art mode only: warn above this many entries, since each inlined cover adds
 *  to the reconcile payload and a large library blows past the host's body limit. `host`
 *  mode (the default) sends references, not bytes, so it has no such ceiling. */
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

	const entries: ProviderEntry[] = [];
	const skipped: SyncReport["skipped"][number][] = [];
	const excluded: SyncReport["excluded"][number][] = [];
	const warnings: string[] = [];
	const perSource: Record<string, number> = {};

	for (const g of exp.games) {
		const title = g.name.trim();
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
		// Last, so `excluded` only ever holds games that would OTHERWISE be included —
		// what the Library page offers a "re-include" button for.
		if (config.gameOverrides[g.id]?.exclude === true) {
			excluded.push({ id: g.id, title });
			continue;
		}

		const art = artFor(g);
		// Where the game lives, when Playnite knows. Every launch here goes through `playnite://`,
		// which hands off to Playnite and exits — so without this the host has nothing left to watch
		// and cannot tell that the GAME ended, only that the launch command did. With it, quitting a
		// Playnite-launched game ends the streaming session like any other title's.
		const installDir = g.installDir?.trim();
		entries.push({
			external_id: g.id,
			title,
			launch: launchCommand(g.id, platform),
			// `art` and `detect` are optionalKeys — omit them, never set them to undefined.
			...(art ? { art } : {}),
			...(installDir ? { detect: { install_dir: installDir } } : {}),
		});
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
			schemaVersion: exp.schema,
			considered: exp.games.length,
			included: entries.length,
			skipped,
			excluded,
			warnings,
			perSource,
		},
	};
};
