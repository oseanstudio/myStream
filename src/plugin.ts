// The Heroic library source: your installed Heroic Games Launcher titles, in the host's library.
//
// One source covers all three of Heroic's backends — legendary (Epic), gog, nile (Amazon) — because
// that is how Heroic itself presents them, and how the host's own scanner did.
//
// Everything below `scan` is Heroic-specific parsing. Everything else — claiming the `heroic` store
// so these entries keep the ids the host's own scanner gave them, the sync engine, the `__config`
// surface, the console registration, and the `detect` / `scan` / `parity` / `uninstall` CLI verbs —
// comes from `defineLibraryPlugin`.
//
// Ported from crates/punktfunk-host/src/library/heroic.rs. The launch VALUE (`<runner>:<appName>`)
// and the `heroic` launch kind are unchanged: the host still owns turning that into a
// `heroic://launch?…` command, so this plugin never constructs a command line.
import * as os from "node:os";
import * as path from "node:path";
import {
	defineLibraryPlugin,
	isDir,
	listDir,
	readJsonCapped,
} from "@punktfunk/plugin-kit/library";
import type { ProviderEntry } from "@punktfunk/plugin-kit/wire";
import { Effect, Schema } from "effect";
import {
	amazonRatings,
	epicRatings,
	lookUpGog,
	withRatings,
} from "./ratings.js";

const HeroicConfig = Schema.Struct({
	/** Where Heroic keeps its config, when it isn't in one of the standard places. */
	configRoot: Schema.optionalKey(
		Schema.String.annotate({
			title: "Heroic config folder",
			description:
				"Absolute path to Heroic's config directory. Leave empty to find it automatically.",
		}),
	),
	/**
	 * Publish a tile that opens Heroic's console mode (design D4) alongside the games. On by
	 * default: it is the couch UI, and it is what lets someone install, update or log in from a
	 * client without reaching for a mouse.
	 */
	consoleMode: Schema.Boolean.annotate({
		title: "Show a Heroic Console Mode tile",
		description:
			"Add a tile that opens Heroic's fullscreen console mode — its gamepad UI. Needs Heroic 2.21 or newer; an older one opens fullscreen on the normal UI.",
		default: true,
	}).pipe(
		Schema.withDecodingDefaultKey(Effect.succeed(true), {
			encodingStrategy: "omit",
		}),
	),
	/**
	 * Publish a tile that opens the ordinary Heroic window (design D4) alongside the games. On by
	 * default because it predates the console tile — see `launcherEntries`.
	 */
	launcher: Schema.Boolean.annotate({
		title: "Show a Heroic tile",
		description:
			"Add a tile that opens Heroic's normal window, so you can manage games from a client.",
		default: true,
	}).pipe(
		Schema.withDecodingDefaultKey(Effect.succeed(true), {
			encodingStrategy: "omit",
		}),
	),
});

/**
 * Heroic's three backends, and the TWO files each of them needs to be read from.
 *
 * `store_cache/<runner>_library.json` is the library cache: every OWNED title, with its art. What it
 * is not is a reliable record of what is INSTALLED, and the three runners differ in a way that is
 * the whole reason this plugin used to list Epic titles and nothing else:
 *
 * - **gog strips install data out of the cache on purpose.** `gog/library.ts` writes a copy of each
 *   title with the comment "Create new object to not write install data into library store", so
 *   every GOG entry on disk reads `is_installed: false` with an empty `install`; Heroic merges the
 *   real state back in at read time, in the backend and again in the frontend. A scan that trusted
 *   the cache therefore dropped **every GOG game**, which is exactly what was reported.
 * - **legendary and nile do bake it in** — but only when a full library refresh rewrites the file.
 *   Installing a game mutates their in-memory map (`installState`) and leaves the cache stale, so
 *   even for those two the cache lags reality until Heroic next refreshes.
 *
 * So each runner's own `installed.json` is the authority on what is installed and where, and the
 * cache is what supplies the title and the art. Verified against Heroic 2.22.1.
 */
const RUNNERS = [
	{
		runner: "legendary",
		file: "legendary_library.json",
		key: "library",
		installed: "legendaryConfig/legendary/installed.json",
	},
	{
		runner: "gog",
		file: "gog_library.json",
		key: "games",
		installed: "gog_store/installed.json",
	},
	{
		runner: "nile",
		file: "nile_library.json",
		key: "library",
		installed: "nile_config/nile/installed.json",
	},
] as const;

/** One of {@link RUNNERS} — the pair of files plus the runner id that ends up in every entry id. */
export type Runner = (typeof RUNNERS)[number];

/**
 * Candidate Heroic config roots: XDG config dir, the classic path, Flatpak, macOS. On Windows the
 * runner is LocalService, whose own %AppData% holds nothing, so every profile's
 * `AppData\Roaming\heroic` is tried and the first one the operator granted answers.
 */
const rootCandidates = (): string[] => {
	if (process.platform === "win32") {
		const users = `${process.env.SystemDrive ?? "C:"}\\Users`;
		return listDir(users).map((name) =>
			path.join(users, name, "AppData\\Roaming\\heroic"),
		);
	}
	const out: string[] = [];
	const xdg = process.env.XDG_CONFIG_HOME;
	if (xdg) out.push(path.join(xdg, "heroic"));
	const home = os.homedir();
	if (home) {
		out.push(path.join(home, ".config/heroic"));
		out.push(
			path.join(home, ".var/app/com.heroicgameslauncher.hgl/config/heroic"),
		);
		// Electron's appData on macOS, laid out as `~/.config/heroic` is.
		out.push(path.join(home, "Library/Application Support/heroic"));
	}
	return out;
};

const configCandidates = (cfg: { configRoot?: string }): string[] => {
	// Trimmed: this is a path someone pasted into a settings field, and a trailing newline would
	// otherwise send them silently back to auto-discovery with no hint that their path was ignored.
	const configured = cfg.configRoot?.trim();
	return [...(configured ? [configured] : []), ...rootCandidates()];
};

const findRoot = (cfg: { configRoot?: string }): string | undefined =>
	configCandidates(cfg).find(isDir);

/** One entry in a runner's cached library array — only the fields we read. */
interface HeroicGame {
	app_name?: string;
	title?: string;
	is_installed?: boolean;
	install?: { install_path?: string };
	art_square?: string;
	art_cover?: string;
	art_background?: string;
	art_logo?: string;
	developer?: string;
	description?: string;
	extra?: {
		about?: { description?: string; shortDescription?: string };
		releaseDate?: string;
		genres?: string[];
	};
}

const text = (v: unknown): string | undefined =>
	typeof v === "string" && v.trim() !== "" ? v.trim() : undefined;

/** What the library cache knows beyond the title: Heroic's own `GameInfo` fields. */
export const metaOf = (
	g: HeroicGame,
): Pick<
	ProviderEntry,
	"description" | "developer" | "release_year" | "genres"
> => {
	const description =
		text(g.extra?.about?.shortDescription) ?? text(g.description);
	const developer = text(g.developer);
	const year = Number(String(g.extra?.releaseDate ?? "").slice(0, 4));
	const genres = (g.extra?.genres ?? []).flatMap((x) => text(x) ?? []);
	return {
		...(description ? { description } : {}),
		...(developer ? { developer } : {}),
		...(year > 1970 ? { release_year: year } : {}),
		...(genres.length > 0 ? { genres } : {}),
	};
};

/**
 * Only `http(s)` art is emitted. A sideloaded title can carry a local `file://` path here, and
 * unlike a path this plugin resolved itself, Heroic's is not one the host should be asked to proxy
 * — it may point anywhere, and the client can't fetch it either. Dropping it degrades to the title
 * card, which is what the in-host scanner did.
 */
const httpArt = (v: string | undefined): string | undefined =>
	v && (v.startsWith("http://") || v.startsWith("https://")) ? v : undefined;

/** One row of a runner's `installed.json` — the union of all three runners' field names. */
interface InstalledRow {
	/** legendary */
	app_name?: string;
	/** gog */
	appName?: string;
	/** nile */
	id?: string;
	/** legendary, gog */
	install_path?: string;
	/** nile */
	path?: string;
}

/**
 * `appName → install directory`, read from the runner's own `installed.json` — the file Heroic keeps
 * current, and for GOG the only place install state exists at all (see {@link RUNNERS}).
 *
 * Three runners, three shapes, disagreeing on both the key and the field names:
 *
 * | runner | file | shape |
 * |---|---|---|
 * | legendary | `legendaryConfig/legendary/installed.json` | object keyed by app name → `{ app_name, install_path }` |
 * | gog | `gog_store/installed.json` | `{ "installed": [ { appName, install_path } ] }` |
 * | nile | `nile_config/nile/installed.json` | bare array of `{ id, path }` |
 *
 * All three collapse to "a list of rows carrying a name and a directory", which is what this
 * returns. A missing, unreadable or unrecognised file is an EMPTY MAP rather than an error: that is
 * the ordinary "this backend is unused" case, and it leaves the cache to answer for legendary and
 * nile exactly as before.
 */
export const installedPaths = (
	root: string,
	file: string,
): Map<string, string> => {
	const doc = readJsonCapped<unknown>(path.join(root, file));
	const rows: unknown[] =
		// nile: the document IS the array.
		Array.isArray(doc)
			? doc
			: typeof doc === "object" && doc !== null
				? // gog: one wrapper key. legendary: the app names are the keys, so the values are
					// the rows. Checking for `installed` first is what keeps those two apart.
					Array.isArray((doc as { installed?: unknown }).installed)
					? (doc as { installed: unknown[] }).installed
					: Object.values(doc)
				: [];

	const out = new Map<string, string>();
	for (const row of rows) {
		if (typeof row !== "object" || row === null) continue;
		const r = row as InstalledRow;
		const app = r.app_name ?? r.appName ?? r.id;
		const dir = r.install_path ?? r.path;
		if (app && dir) out.set(app, dir);
	}
	return out;
};

/** Install dirs baked into a runner's cache, for entries still marked installed there. */
const cachedInstallDirs = (root: string, r: Runner): string[] => {
	const doc = readJsonCapped<Record<string, unknown>>(
		path.join(root, "store_cache", r.file),
		32 * 1024 * 1024,
	);
	const arr = doc?.[r.key];
	if (!Array.isArray(arr)) return [];
	return arr.flatMap((g) => {
		const game = g as HeroicGame;
		const dir =
			game.is_installed === true ? text(game.install?.install_path) : undefined;
		return dir ? [dir] : [];
	});
};

/**
 * Every folder this plugin reads: the Heroic roots themselves, then the folders holding the install
 * dirs their current state names. Roots are unfiltered so the host can tell a sandboxed `missing`
 * from absent. `p` is the path rules of the host's OS, which Heroic's own files are written in.
 */
export const wantedDirs = (
	cfg: { configRoot?: string },
	p: typeof path.win32 = path,
): string[] => {
	const roots = configCandidates(cfg);
	return [
		...new Set([
			...roots,
			...roots.flatMap((root) =>
				RUNNERS.flatMap((r) => [
					...installedPaths(root, r.installed).values(),
					...cachedInstallDirs(root, r),
				]).map((dir) => installRoot(dir, p)),
			),
		]),
	];
};

/** `X:\Users\<name>`: a Windows profile folder, which the host never grants. */
const windowsProfile = (dir: string): boolean =>
	/^[a-z]:\\users\\[^\\]+\\?$/i.test(path.win32.normalize(dir));

/**
 * The folder to ask for one install dir: its parent, so one grant covers every game installed
 * beside it. A home folder and a filesystem root are never granted, so a game directly in either
 * asks for itself. On Windows every profile folder counts as a home: the runner's own is not the
 * player's.
 */
export const installRoot = (
	dir: string,
	p: typeof path.win32 = path,
): string => {
	const parent = p.dirname(dir);
	const home =
		p.sep === "\\" ? windowsProfile(parent) : parent === os.homedir();
	return home || parent === p.dirname(parent) ? dir : parent;
};

/**
 * The age ratings one runner's own records hold for a game: legendary keeps a file per game, nile
 * one for the library. GOG's records hold none; {@link lookUpGog} asks GOG.
 */
const recordedRatings = (
	root: string,
	r: Runner,
): ((appName: string) => string[]) => {
	if (r.runner === "legendary") {
		const dir = path.join(root, "legendaryConfig", "legendary", "metadata");
		return (appName) =>
			/^[\w.-]+$/.test(appName)
				? epicRatings(
						readJsonCapped<{ metadata?: unknown }>(
							path.join(dir, `${appName}.json`),
						)?.metadata,
					)
				: [];
	}
	if (r.runner === "gog") return () => [];
	const doc = readJsonCapped<unknown>(
		path.join(root, "nile_config", "nile", "library.json"),
		32 * 1024 * 1024,
	);
	const games = new Map(
		(Array.isArray(doc) ? doc : []).map((g) => [
			(g as { product?: { id?: unknown } } | null)?.product?.id,
			g,
		]),
	);
	return (appName) => amazonRatings(games.get(appName));
};

/** The installed titles of one runner: its library cache, with install state from its own store. */
export const runnerGames = (root: string, r: Runner): ProviderEntry[] => {
	// A missing cache file is the normal "this backend is unused" case, not an error.
	const doc = readJsonCapped<Record<string, unknown>>(
		path.join(root, "store_cache", r.file),
		// These caches carry every OWNED title with its art URLs, so they run large on a big
		// account — well past the default manifest cap.
		32 * 1024 * 1024,
	);
	const arr = doc?.[r.key];
	if (!Array.isArray(arr)) return [];
	const installed = installedPaths(root, r.installed);
	const ratingsOf = recordedRatings(root, r);

	const out: ProviderEntry[] = [];
	for (const g of arr as HeroicGame[]) {
		const appName = g.app_name;
		if (!appName) continue;
		// The installed store first — it is current, and for GOG it is the only source there is. The
		// cache is the fallback, so a runner whose installed.json we cannot read still lists whatever
		// its last refresh baked in, which is the pre-existing behaviour rather than nothing.
		const installPath =
			installed.get(appName) ??
			(g.is_installed === true ? g.install?.install_path : undefined);
		// Requiring the install dir to EXIST works around Heroic's gog `is_installed` bug (#2691) and
		// prunes a stale cache, and the dir doubles as this title's detect signal.
		if (!installPath || !isDir(installPath)) continue;

		const entry: ProviderEntry = {
			// `<runner>:<appName>` — the host composes `heroic:<that>`, byte-identical to what the
			// built-in scanner produced.
			external_id: `${r.runner}:${appName}`,
			title: g.title || appName,
			launch: { kind: "heroic", value: `${r.runner}:${appName}` },
			art: {
				portrait: httpArt(g.art_square) ?? null,
				header: httpArt(g.art_cover) ?? null,
				hero: httpArt(g.art_background) ?? httpArt(g.art_cover) ?? null,
				logo: httpArt(g.art_logo) ?? null,
			},
			detect: {
				install_dir: installPath,
				// Heroic hands off to legendary/gogdl/nile, so the host never sees the game's own
				// process any other way. The env marker is a second, cheap signal in the union — it is
				// load-bearing under Proton, where the process tree tells you very little (verified
				// on-glass 2026-07-27), and harmless on a Heroic version that doesn't set it.
				env_marker: { key: "HEROIC_APP_NAME", value: appName },
			},
			platform: "PC",
			...metaOf(g),
		};
		out.push(withRatings(entry, ratingsOf(appName)));
	}
	return out;
};

/**
 * The tiles that open Heroic itself rather than a game (design D4) — its console mode, and its
 * ordinary window.
 *
 * `launcher_ui` is valued by which launcher UI to open, never by a command: the host resolves
 * `heroic` to the native binary or the Flatpak (minus the `--no-gui` and the URI that game entries
 * carry, so the window itself opens) and `heroic-console` to the same prefix plus the two flags
 * console mode needs (D1). A plugin cannot publish a `command` kind at all since the 2026-08-05
 * review made that operator-only, which is exactly why the flags live in the host and not here.
 *
 * Console mode is Heroic's couch front end — the Big Picture of this launcher — and it is the tile
 * worth having on a stream, so it is the one that is on by default. The window tile stays on too:
 * it was there before this pair existed, and quietly removing a tile someone uses is worse than
 * showing two. Either can be switched off in the plugin's settings.
 *
 * CAVEAT: Heroic is a single-instance Electron app, so if a Heroic window is ALREADY open on the box
 * the spawned process forwards to it and exits — which for the console tile also means it opens in
 * whatever mode that existing window is in. The host's launch path documents the same caveat for
 * game launches; keeping the session alive across it is WP-B1.
 *
 * No art on purpose - see the lutris plugin: a square app icon cover-cropped into a 2:3 tile
 * looks broken, and every client renders an art-less launcher entry deliberately. `icon` is how
 * the tile gets its mark anyway — a token each client resolves against the vector it bundles,
 * falling back to the named accent face on a client that ships no Heroic mark. Both tiles carry the
 * same mark, because they open the same app; their titles are what tell them apart (the Steam
 * plugin's Big Picture / desktop pair does exactly this).
 *
 * A standalone exported function so it is testable without standing up the whole plugin —
 * the same reason `artFile` is exported.
 */
export const launcherEntries = (cfg: {
	launcher?: boolean;
	consoleMode?: boolean;
}): ProviderEntry[] => {
	const out: ProviderEntry[] = [];
	if (cfg.consoleMode !== false) {
		out.push({
			// The host composes `heroic:console`; game ids are `<runner>:<appName>`, so neither this
			// nor `launcher` can collide with one.
			external_id: "console",
			title: "Heroic Console Mode",
			role: "launcher",
			icon: "heroic",
			launch: { kind: "launcher_ui", value: "heroic-console" },
			platform: "PC",
		});
	}
	if (cfg.launcher !== false) {
		out.push({
			external_id: "launcher",
			title: "Heroic",
			role: "launcher",
			icon: "heroic",
			launch: { kind: "launcher_ui", value: "heroic" },
			platform: "PC",
		});
	}
	return out;
};

export const plugin = defineLibraryPlugin({
	// One string: plugin id, provider id, store claim, and the id of the built-in scanner this
	// replaces — matching the package and repo names too.
	name: "heroic",
	title: "Heroic (Epic / GOG / Amazon)",
	configSchema: HeroicConfig,

	detect: (cfg) => Effect.sync(() => findRoot(cfg) !== undefined),

	scan: (cfg) =>
		Effect.gen(function* () {
			const root = findRoot(cfg);
			if (!root) return [];
			const games = RUNNERS.flatMap((r) => runnerGames(root, r));
			const gogId = (e: ProviderEntry) => /^gog:(.+)$/.exec(e.external_id)?.[1];
			const gog = yield* lookUpGog(
				"heroic",
				games.flatMap((e) => gogId(e) ?? []),
			);
			return games.map((e) => withRatings(e, gog[gogId(e) ?? ""]));
		}),

	launchers: launcherEntries,

	wants: wantedDirs,

	// Both halves of what a scan reads. `store_cache` is rewritten on a library refresh; each
	// runner's installed.json is written the moment a game finishes installing — so watching only
	// the caches (as this did) left a new game waiting for the next poll even once its install state
	// was on disk. A dir that doesn't exist is simply unwatchable and the poll covers it.
	watchDirs: (cfg) => {
		const root = findRoot(cfg);
		if (!root) return [];
		return [
			path.join(root, "store_cache"),
			...RUNNERS.map((r) => path.join(root, path.dirname(r.installed))),
		];
	},
});
