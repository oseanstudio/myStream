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

/**
 * How the host launches a Playnite title: the `playnite` kind, valued by the game's GUID.
 *
 * This used to be `kind: "command"` (a `start \"\" \"playnite://…\"` shell line). The 2026-08-05
 * security review made `command` operator-only, which refuses a PLUGIN's whole reconcile payload —
 * so every entry here, launcher tile included, was unpublishable until the host grew a typed
 * `playnite` kind. The host now builds the URI itself and hands it to explorer.exe (D1: the plugin
 * supplies a validated value, never a command line), and it GUID-validates the value on the way in.
 */
export const launchSpec = (id: string): ProviderEntry["launch"] => ({
	kind: "playnite",
	value: id,
});

const sourceKey = (g: ExportedGame): string => g.source ?? "(none)";

/** A trimmed value, or undefined when there is nothing left. Blank is not a value: an empty
 *  `install_dir` would prefix-match every process on the box, and the host ACTS on these matches
 *  (it ends them), so the host rejects blanks outright. Trim here rather than hope. */
const trimmed = (v: string | null | undefined): string | undefined => {
	const t = v?.trim();
	return t ? t : undefined;
};

/**
 * How the host recognizes this game's process, from whatever Playnite knew — or `undefined` when
 * it knew nothing.
 *
 * Every Playnite launch goes through `playnite://`, which hands the request to Playnite and exits.
 * So the host never holds the game's own process and this hint is the only thing tying the
 * streaming session to the game rather than to a forwarder that is already gone. Without it the
 * title is honestly untrackable: the host reports it `untracked` and quitting the game cannot end
 * the session.
 *
 * The three signals are a UNION, not a fallback chain — the host matches on any of them, so a game
 * that re-execs into a differently-named binary under the same directory still matches. Send
 * everything that resolved.
 *
 * ⚠ Returns `undefined` rather than an empty object when nothing resolved: `detect` is an
 * `optionalKey`, and an empty hint is not the same claim as no hint.
 */
export const detectFor = (g: ExportedGame): ProviderEntry["detect"] => {
	const hint = {
		...(trimmed(g.installDir) ? { install_dir: trimmed(g.installDir) } : {}),
		...(trimmed(g.exe) ? { exe: trimmed(g.exe) } : {}),
		...(trimmed(g.processName) ? { process_name: trimmed(g.processName) } : {}),
	};
	return Object.keys(hint).length > 0 ? hint : undefined;
};

/** Playnite names PC platforms "PC (Windows)"; every other store says "PC". */
export const platformFor = (
	platforms: ReadonlyArray<string>,
): string | undefined => {
	const p = trimmed(platforms[0]);
	return p === undefined ? undefined : /^pc\b/i.test(p) ? "PC" : p;
};

/**
 * Playnite's age ratings as the host names them. Playnite takes each name from the store it read,
 * or from the user, so `ESRB E10` and `pegi 12` both occur. Any other board's is left out.
 */
export const ageRatingsFor = (names: ReadonlyArray<string>): string[] =>
	names.flatMap((name) => {
		const m = /^(PEGI|ESRB|USK)[\s:_-]*(\S+)$/.exec(name.trim().toUpperCase());
		return m ? [`${m[1]} ${m[2] === "E10" ? "E10+" : m[2]}`] : [];
	});

/** The entry's metadata from Playnite's own fields; absent ones stay absent. */
export const metaFor = (
	g: ExportedGame,
): Pick<
	ProviderEntry,
	| "platform"
	| "developer"
	| "publisher"
	| "release_year"
	| "genres"
	| "description"
> => {
	const platform = platformFor(g.platforms);
	const developer = g.developers.join(", ");
	const publisher = g.publishers.join(", ");
	const description = trimmed(g.description);
	const year = g.releaseYear ?? 0;
	const ages = ageRatingsFor(g.ageRatings);
	return {
		...(platform ? { platform } : {}),
		...(developer ? { developer } : {}),
		...(publisher ? { publisher } : {}),
		...(year > 1970 ? { release_year: year } : {}),
		...(g.genres.length > 0 ? { genres: g.genres } : {}),
		...(description ? { description } : {}),
		// A host that knows no ratings ignores them.
		...(ages.length > 0 ? { age_ratings: ages } : {}),
	};
};

export interface ComputeInput {
	readonly exp: LibraryExport;
	readonly config: Config;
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

/**
 * One filter list as a matchable set: case-folded, trimmed, and with BLANK entries dropped.
 *
 * Blank is the load-bearing part. A game with no source matches as `""` below, so an empty string
 * in `excludeSources` would exclude every manual and standalone title. The UI strips blank rows on
 * save (`withoutBlankEntries`); this covers configs that already hold one, including hand-edited
 * files.
 */
const matchSet = (list: ReadonlyArray<string>): ReadonlySet<string> =>
	new Set(list.map((s) => s.trim().toLowerCase()).filter((s) => s.length > 0));

export const computeEntries = ({
	exp,
	config,
	artFor,
}: ComputeInput): ComputeResult => {
	const { filter } = config;
	const includeSources = matchSet(filter.sources);
	const excludeSources = matchSet(filter.excludeSources);
	const excludeCategories = matchSet(filter.excludeCategories);
	const excludeFeatures = matchSet(filter.excludeFeatures);
	const excludeTags = matchSet(filter.excludeTags);
	/** The first of `values` that is in `wanted` (case/space-folded), or undefined. */
	const firstMatch = (
		values: ReadonlyArray<string>,
		wanted: ReadonlySet<string>,
	) =>
		wanted.size === 0
			? undefined
			: values.find((v) => wanted.has(v.trim().toLowerCase()));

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
		const src = (g.source ?? "").trim().toLowerCase();
		if (includeSources.size > 0 && !includeSources.has(src)) {
			skip(`source "${g.source ?? "(none)"}" not in include list`);
			continue;
		}
		if (excludeSources.has(src)) {
			skip(`source "${g.source ?? "(none)"}" excluded`);
			continue;
		}
		const badCategory = firstMatch(g.categories, excludeCategories);
		if (badCategory !== undefined) {
			skip(`category "${badCategory}" excluded`);
			continue;
		}
		const badFeature = firstMatch(g.features, excludeFeatures);
		if (badFeature !== undefined) {
			skip(`feature "${badFeature}" excluded`);
			continue;
		}
		const badTag = firstMatch(g.tags, excludeTags);
		if (badTag !== undefined) {
			skip(`tag "${badTag}" excluded`);
			continue;
		}
		// Last, so `excluded` only ever holds games that would OTHERWISE be included —
		// what the Library page offers a "re-include" button for.
		if (config.gameOverrides[g.id]?.exclude === true) {
			excluded.push({ id: g.id, title });
			continue;
		}

		const art = artFor(g);
		const detect = detectFor(g);
		entries.push({
			external_id: g.id,
			title,
			launch: launchSpec(g.id),
			// `art` and `detect` are optionalKeys — omit them, never set them to undefined.
			...(art ? { art } : {}),
			...(detect ? { detect } : {}),
			...metaFor(g),
		});
		const key = sourceKey(g);
		perSource[key] = (perSource[key] ?? 0) + 1;
	}

	// Stable order (by title) so the reconcile fingerprint is deterministic across reads.
	entries.sort((a, b) => a.title.localeCompare(b.title));

	// How many GAMES were included — captured before the launcher tile joins them, so the report
	// keeps meaning "titles synced".
	const includedGames = entries.length;

	// The tile that opens Playnite's own Fullscreen UI (design D4). Appended after the sort, so it
	// never perturbs the games' order; clients group launcher entries ahead of titles themselves,
	// so its position in the payload does not matter.
	//
	// `launcher_ui` is valued by store id and the host resolves it to Playnite's
	// Playnite.FullscreenApp.exe. Fullscreen, not Desktop, is deliberate — and it is also why this
	// cannot ride the `playnite://` URI the games use: that handler is registered to the DESKTOP
	// app, so no URI can open fullscreen mode at all.
	//
	// `icon` names Playnite's mark rather than sending it: unlike the games below, this tile has no
	// art and wants none — a square logo cover-cropped into a 2:3 poster is a strip. Each client
	// draws the mark from the vector it bundles, and one that ships none falls back to the accent
	// face with "Playnite" on it.
	if (config.launcher) {
		entries.push({
			// Playnite ids are GUIDs, so this cannot collide with a game.
			external_id: "launcher",
			title: "Playnite",
			role: "launcher",
			icon: "playnite",
			launch: { kind: "launcher_ui", value: "playnite" },
		});
	}

	if (config.art.mode === "dataurl" && includedGames > WARN_ENTRIES) {
		warnings.push(
			`${includedGames} entries with art.mode "dataurl" — inlined covers will exceed the host's reconcile body limit. Switch to art.mode "host" (the default), which serves covers by path.`,
		);
	}

	return {
		entries,
		report: {
			generatedAt: exp.generatedAt,
			schemaVersion: exp.schema,
			considered: exp.games.length,
			included: includedGames,
			skipped,
			excluded,
			warnings,
			perSource,
		},
	};
};
