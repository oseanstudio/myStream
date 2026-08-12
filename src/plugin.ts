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
	readJsonCapped,
} from "@punktfunk/plugin-kit/library";
import type { ProviderEntry } from "@punktfunk/plugin-kit/wire";
import { Effect, Schema } from "effect";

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
	 * Publish a tile that opens the Heroic window itself (design D4) alongside the games. On by
	 * default: it is what lets someone install, update or log in from the couch.
	 */
	launcher: Schema.Boolean.annotate({
		title: "Show a Heroic tile",
		description:
			"Add a tile that opens Heroic itself, so you can manage games from a client.",
	}).pipe(
		Schema.withDecodingDefaultKey(Effect.succeed(true), {
			encodingStrategy: "omit",
		}),
	),
});

/** Heroic's three backends: (store_cache file, runner id, the electron-store key holding games). */
const RUNNERS = [
	{ file: "legendary_library.json", runner: "legendary", key: "library" },
	{ file: "gog_library.json", runner: "gog", key: "games" },
	{ file: "nile_library.json", runner: "nile", key: "library" },
] as const;

/** Candidate Heroic config roots: XDG config dir, the classic path, Flatpak. */
const rootCandidates = (): string[] => {
	const out: string[] = [];
	const xdg = process.env.XDG_CONFIG_HOME;
	if (xdg) out.push(path.join(xdg, "heroic"));
	const home = os.homedir();
	if (home) {
		out.push(path.join(home, ".config/heroic"));
		out.push(
			path.join(home, ".var/app/com.heroicgameslauncher.hgl/config/heroic"),
		);
	}
	return out;
};

const findRoot = (cfg: { configRoot?: string }): string | undefined =>
	[...(cfg.configRoot ? [cfg.configRoot] : []), ...rootCandidates()].find(
		isDir,
	);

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
}

/**
 * Only `http(s)` art is emitted. A sideloaded title can carry a local `file://` path here, and
 * unlike a path this plugin resolved itself, Heroic's is not one the host should be asked to proxy
 * — it may point anywhere, and the client can't fetch it either. Dropping it degrades to the title
 * card, which is what the in-host scanner did.
 */
const httpArt = (v: string | undefined): string | undefined =>
	v && (v.startsWith("http://") || v.startsWith("https://")) ? v : undefined;

/** The installed titles in one runner's `store_cache/*_library.json`. */
export const runnerGames = (
	root: string,
	file: string,
	runner: string,
	key: string,
): ProviderEntry[] => {
	// A missing cache file is the normal "this backend is unused" case, not an error.
	const doc = readJsonCapped<Record<string, unknown>>(
		path.join(root, "store_cache", file),
		// These caches carry every OWNED title with its art URLs, so they run large on a big
		// account — well past the default manifest cap.
		32 * 1024 * 1024,
	);
	const arr = doc?.[key];
	if (!Array.isArray(arr)) return [];

	const out: ProviderEntry[] = [];
	for (const g of arr as HeroicGame[]) {
		// The cache also lists owned-but-not-installed titles.
		if (g.is_installed !== true) continue;
		// Requiring the install dir to EXIST works around Heroic's gog `is_installed` bug (#2691),
		// and the dir doubles as this title's detect signal.
		const installPath = g.install?.install_path;
		if (!installPath || !isDir(installPath)) continue;
		const appName = g.app_name;
		if (!appName) continue;

		out.push({
			// `<runner>:<appName>` — the host composes `heroic:<that>`, byte-identical to what the
			// built-in scanner produced.
			external_id: `${runner}:${appName}`,
			title: g.title || appName,
			launch: { kind: "heroic", value: `${runner}:${appName}` },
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
		});
	}
	return out;
};

/**
 * The tile that opens Heroic itself (design D4).
 *
 * `launcher_ui` is valued by *store id*, never a command: the host resolves "heroic" to the
 * native binary or the Flatpak, minus the `--no-gui` and the URI that game entries carry, so
 * the window itself opens (D1). A plugin cannot publish a `command` kind at all since the
 * 2026-08-05 review made that operator-only.
 *
 * CAVEAT: Heroic is a single-instance Electron app, so if a Heroic window is ALREADY open on
 * the box the spawned process forwards to it and exits. The host's launch path documents the
 * same caveat for game launches; keeping the session alive across it is WP-B1.
 *
 * No art on purpose - see the lutris plugin: a square app icon cover-cropped into a 2:3 tile
 * looks broken, and every client renders an art-less launcher entry deliberately. `icon` is how
 * the tile gets its mark anyway — a token each client resolves against the vector it bundles,
 * falling back to the named accent face on a client that ships no Heroic mark.
 *
 * A standalone exported function so it is testable without standing up the whole plugin —
 * the same reason `artFile` is exported.
 */
export const launcherEntries = (cfg: {
	launcher?: boolean;
}): ProviderEntry[] =>
	cfg.launcher === false
		? []
		: [
				{
					external_id: "launcher",
					title: "Heroic",
					role: "launcher",
					icon: "heroic",
					launch: { kind: "launcher_ui", value: "heroic" },
					platform: "PC",
				},
			];

export const plugin = defineLibraryPlugin({
	// One string: plugin id, provider id, store claim, and the id of the built-in scanner this
	// replaces — matching the package and repo names too.
	name: "heroic",
	configSchema: HeroicConfig,

	detect: (cfg) => Effect.sync(() => findRoot(cfg) !== undefined),

	scan: (cfg) =>
		Effect.sync(() => {
			const root = findRoot(cfg);
			if (!root) return [];
			return RUNNERS.flatMap((r) => runnerGames(root, r.file, r.runner, r.key));
		}),

	launchers: launcherEntries,

	// Heroic rewrites these caches when a game is installed or removed.
	watchDirs: (cfg) => {
		const root = findRoot(cfg);
		return root ? [path.join(root, "store_cache")] : [];
	},
});
