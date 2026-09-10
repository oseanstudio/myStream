// The Steam library source: your installed Steam games AND your non-Steam shortcuts, in the host's
// library — plus the Big Picture tile.
//
// Everything else — claiming the `steam` store so these entries keep the ids the host's own scanner
// gave them, the sync engine, the `__config` surface, the console registration, and the `detect` /
// `scan` / `parity` / `uninstall` CLI verbs — comes from `defineLibraryPlugin`. The VDF, shortcut,
// root-discovery and art parsers all come from `@punktfunk/plugin-kit/library`, which is where they
// were put for exactly this port.
//
// Ported from crates/punktfunk-host/src/library/steam.rs — the biggest of the six scanners, and
// deliberately the LAST to move, so the seam was proven by the other five first.
//
// Runs under the plugin runner's principal. On Windows that is NT AUTHORITY\LocalService: HKLM is
// readable there (measured 2026-08-06), which is what `steamRoots()` needs, but HKCU is not — the
// kit's root discovery is built around that. On Linux the runner is the user's own systemd service,
// so `~/.steam` and `~/.var/app` are directly readable.
import * as path from "node:path";
import {
	ART_KINDS,
	type ArtKind,
	defineLibraryPlugin,
	fileUrl,
	findGridArtFile,
	findLocalArtFile,
	isDir,
	isSteamTool,
	listDir,
	MAX_CACHE_BYTES,
	MAX_MANIFEST_BYTES,
	parseAppManifest,
	parseShortcuts,
	readBytesCapped,
	readTextCapped,
	shortcutGameId,
	steamCdnUrl,
	steamLibraryDirs,
	steamRoots,
	steamUserConfigDirs,
} from "@punktfunk/plugin-kit/library";
import type { Artwork, ProviderEntry } from "@punktfunk/plugin-kit/wire";
import { Effect, Schema } from "effect";

const SteamConfig = Schema.Struct({
	/**
	 * Publish a tile that opens Steam Big Picture (design D4). On by default: it is the couch UI,
	 * and reaching it is most of the point of streaming a Steam machine.
	 */
	bigPicture: Schema.Boolean.annotate({
		title: "Show a Big Picture tile",
		description: "Add a tile that opens Steam Big Picture.",
	}).pipe(
		Schema.withDecodingDefaultKey(Effect.succeed(true), {
			encodingStrategy: "omit",
		}),
	),
	/**
	 * Publish a tile that opens the ordinary desktop Steam client. Off by default — on a stream it
	 * is rarely what you want, and it is one more card in front of the games.
	 */
	desktopClient: Schema.Boolean.annotate({
		title: "Show a desktop Steam tile",
		description: "Add a tile that opens the normal Steam client window.",
	}).pipe(
		Schema.withDecodingDefaultKey(Effect.succeed(false), {
			encodingStrategy: "omit",
		}),
	),
	/**
	 * Include the installed Steam games. Off with `shortcuts` off leaves the Big Picture tile
	 * alone in the library — the couch-only setup a stream host is often wanted for.
	 */
	installedGames: Schema.Boolean.annotate({
		title: "Include installed Steam games",
		description:
			"Turn this off, and non-Steam shortcuts too, to publish only the Big Picture tile.",
	}).pipe(
		Schema.withDecodingDefaultKey(Effect.succeed(true), {
			encodingStrategy: "omit",
		}),
	),
	/** Include the user's non-Steam shortcuts. On by default — the host's scanner included them. */
	shortcuts: Schema.Boolean.annotate({
		title: "Include non-Steam shortcuts",
		description:
			"Include the games you added to Steam yourself. Hidden ones are always skipped.",
	}).pipe(
		Schema.withDecodingDefaultKey(Effect.succeed(true), {
			encodingStrategy: "omit",
		}),
	),
});

type Config = {
	bigPicture?: boolean;
	desktopClient?: boolean;
	installedGames?: boolean;
	shortcuts?: boolean;
};

/**
 * Artwork for an appid: the local Steam caches first (exact — no guessing), then the flat CDN URL.
 *
 * The order matters and is carried over from the host. Newer or recently-updated titles serve their
 * CDN assets from a per-asset-hash path a client cannot predict, so the flat URL 404s for them,
 * while `appcache/librarycache` holds the very bytes Steam itself is displaying. `userdata/…/grid`
 * comes first of all because it is the user's own override — and for a non-Steam shortcut it is the
 * ONLY art that exists.
 *
 * Local files are emitted as `file://` URLs: the host proxies the bytes, so the reconcile payload
 * stays tiny. Inlining covers is what blew the host's 2 MB body limit at 49 titles during the
 * playnite work.
 */
export const artFor = (
	appid: number,
	roots: readonly string[],
	configDirs: readonly string[],
): Artwork => {
	const out: Record<string, string> = {};
	for (const kind of ART_KINDS) {
		const local =
			configDirs
				.map((d) => findGridArtFile(d, appid, kind))
				.find((p): p is string => !!p) ??
			roots
				.map((r) => findLocalArtFile(r, appid, kind))
				.find((p): p is string => !!p);
		if (local) {
			out[kind] = fileUrl(local);
			continue;
		}
		// A shortcut's appid has the high bit set and is never a real store appid, so the CDN has
		// nothing for it — `steamCdnUrl` returns undefined and the tile stays art-less rather than
		// pointing at a guaranteed 404.
		const cdn = steamCdnUrl(appid, kind as ArtKind);
		if (cdn) out[kind] = cdn;
	}
	return out as Artwork;
};

/** Installed titles from every library's `steamapps/appmanifest_*.acf`. First library wins. */
export const installedApps = (
	libraryDirs: readonly string[],
): Map<number, { appid: number; name: string; installDir?: string }> => {
	const byAppid = new Map<
		number,
		{ appid: number; name: string; installDir?: string }
	>();
	for (const steamapps of libraryDirs) {
		for (const file of listDir(steamapps)) {
			if (!file.startsWith("appmanifest_") || !file.endsWith(".acf")) continue;
			const text = readTextCapped(
				path.join(steamapps, file),
				MAX_MANIFEST_BYTES,
			);
			if (!text) continue;
			const m = parseAppManifest(text);
			if (!m) continue;
			// An appid present in several libraries dedups to the first one seen.
			if (byAppid.has(m.appid)) continue;
			const installDir = m.installdir
				? path.join(steamapps, "common", m.installdir)
				: undefined;
			byAppid.set(m.appid, {
				appid: m.appid,
				name: m.name,
				...(installDir && isDir(installDir) ? { installDir } : {}),
			});
		}
	}
	return byAppid;
};

/**
 * The launcher tiles (design D4).
 *
 * `steam_ui` is the one launch kind with two values, because Steam genuinely has two UIs. The host
 * turns them into `steam -gamepadui` / `steam` (Linux) or the matching `steam://open/…` URI
 * (Windows) — the plugin never constructs a command line (D1).
 *
 * Both carry `icon: "steam"` — the same mark, because they open the same client into different
 * front ends; their titles are what tell them apart. The token names a mark each client draws from
 * the vector it bundles rather than sending art, which a 2:3 cover-crop would reduce to a strip.
 */
export const launcherEntries = (cfg: Config): ProviderEntry[] => {
	const out: ProviderEntry[] = [];
	if (cfg.bigPicture !== false) {
		out.push({
			// The host composes `steam:big-picture`; real appids are digits, so no collision.
			external_id: "big-picture",
			title: "Steam Big Picture",
			role: "launcher",
			icon: "steam",
			launch: { kind: "steam_ui", value: "bigpicture" },
			platform: "PC",
		});
	}
	if (cfg.desktopClient === true) {
		out.push({
			external_id: "desktop",
			title: "Steam",
			role: "launcher",
			icon: "steam",
			launch: { kind: "steam_ui", value: "desktop" },
			platform: "PC",
		});
	}
	return out;
};

export const plugin = defineLibraryPlugin({
	// One string: plugin id, provider id, store claim, and the id of the built-in scanner this
	// replaces — matching the package and repo names too. For steam this is the most load-bearing
	// instance of that rule: `steam:<appid>` ids are what the GameStream app list and every client's
	// art cache are keyed by.
	name: "steam",
	title: "Steam",
	configSchema: SteamConfig,

	detect: (_cfg) => Effect.sync(() => steamLibraryDirs().length > 0),

	scan: (cfg) =>
		Effect.sync(() => {
			const roots = steamRoots();
			const configDirs = steamUserConfigDirs(roots);
			const out: ProviderEntry[] = [];

			const installed =
				cfg.installedGames === false
					? []
					: installedApps(steamLibraryDirs(roots)).values();
			for (const app of installed) {
				// Steam installs runtimes and redistributables as "apps" too; a GAME library must
				// not list Proton or the Linux Runtime. The parity harness compares entry sets, so
				// a stray tool row would fail it.
				if (isSteamTool(app.appid, app.name)) continue;
				out.push({
					external_id: String(app.appid),
					title: app.name,
					launch: { kind: "steam_appid", value: String(app.appid) },
					art: artFor(app.appid, roots, configDirs),
					// The appid alone is authoritative on Linux — Steam wraps every launch, native
					// or Proton, in a reaper whose lifetime is exactly the game's. Windows has no
					// reaper to watch, so the install dir is what its matcher keys off.
					detect: {
						steam_appid: app.appid,
						...(app.installDir ? { install_dir: app.installDir } : {}),
					},
					platform: "PC",
				});
			}

			if (cfg.shortcuts !== false)
				out.push(...shortcutEntries(roots, configDirs));
			// One filter for every source above: `external_id` is the appid for a store title and
			// for a shortcut alike, which is exactly what the hidden collection lists.
			const hidden = hiddenAppIds(configDirs);
			return out.filter((e) => !hidden.has(Number(e.external_id)));
		}),

	launchers: launcherEntries,

	// Steam rewrites a library's steamapps dir on install/remove/update, and shortcuts.vdf when the
	// user adds a non-Steam game.
	watchDirs: (_cfg) => [
		...steamLibraryDirs(),
		...steamUserConfigDirs().filter(isDir),
	],
});

/**
 * Non-Steam shortcuts, from each user's `userdata/<id>/config/shortcuts.vdf`.
 *
 * These have no `appmanifest`, so the manifest walk cannot see them — they are gathered separately.
 * Three behaviours are carried over from the host scanner verbatim, because the parity harness
 * compares the resulting set:
 *
 *   * a shortcut Steam has hidden (`IsHidden`) is skipped — see {@link hiddenAppIds} for the
 *     modern list, which is where a hide made this decade actually lands;
 *   * duplicate appids across user profiles collapse to the first seen;
 *   * the launch value is the **64-bit** `rungameid` composition, NOT the 32-bit appid — handing
 *     `rungameid` the bare appid does not launch a shortcut. `shortcutGameId` is the kit's
 *     implementation of that composition.
 */
export const shortcutEntries = (
	roots: readonly string[],
	configDirs: readonly string[],
): ProviderEntry[] => {
	const out: ProviderEntry[] = [];
	const seen = new Set<number>();
	for (const dir of configDirs) {
		const buf = readBytesCapped(
			path.join(dir, "shortcuts.vdf"),
			MAX_CACHE_BYTES,
		);
		if (!buf) continue;
		for (const sc of parseShortcuts(buf)) {
			if (sc.hidden || seen.has(sc.appid)) continue;
			seen.add(sc.appid);
			out.push({
				external_id: String(sc.appid),
				title: sc.name,
				launch: { kind: "steam_appid", value: shortcutGameId(sc.appid) },
				art: artFor(sc.appid, roots, configDirs),
				// Steam's stored target is quoted and may carry trailing arguments; the exe is the
				// only detect signal a shortcut has, and the host does not own its process.
				...detectFromExe(sc.exe),
				platform: "PC",
			});
		}
	}
	return out;
};

const HIDDEN_COLLECTION_KEY = "user-collections.hidden";

/**
 * The appids in one `localconfig.vdf`'s hidden collection.
 *
 * A text scan rather than a parse. The payload is JSON inside a JSON string inside a VDF string,
 * and Steam has already moved it once (a bare `user-collections.hidden` key, then a cloud-storage
 * envelope around the same key), so the escape depth is not fixed: `\\*` before each quote takes
 * either. Anchoring on the collection key and reading the first `added` after it survives both.
 *
 * Anything unrecognized yields no ids, which shows a title too many rather than swallowing a
 * library.
 */
export const parseHiddenAppIds = (text: string): number[] => {
	const at = text.indexOf(HIDDEN_COLLECTION_KEY);
	if (at === -1) return [];
	// Bounded: the value follows its key, and an unbounded `[^\]]*` over a multi-MB file does not.
	const found = /\\*"added\\*"\s*:\s*\[([^\]]*)\]/.exec(
		text.slice(at, at + 512 * 1024),
	);
	if (!found) return [];
	// `?? ""` is the shim for tsc's index check: a capture that matched is never absent.
	const ids = (found[1] ?? "").split(",").map((n) => Number(n.trim()));
	// A shortcut appid has the high bit set and Steam may write it signed; `>>> 0` is the unsigned
	// form `parseShortcuts` produces, or the two never match.
	return ids.filter((n) => Number.isInteger(n) && n !== 0).map((n) => n >>> 0);
};

/**
 * Every appid Steam has hidden, across the box's user profiles.
 *
 * Modern Steam does not write `shortcuts.vdf`'s `IsHidden` any more: hiding a title — a store game
 * or a non-Steam shortcut alike — adds its appid to the built-in `hidden` collection, which the
 * client keeps in a Chromium LevelDB and mirrors into `localconfig.vdf` on sync. The mirror is the
 * only copy a plugin can read, so a hide made while Steam is running lands here at its next sync,
 * not instantly. `watchDirs` already covers this dir, so that write rescans on its own.
 */
export const hiddenAppIds = (configDirs: readonly string[]): Set<number> => {
	const out = new Set<number>();
	for (const dir of configDirs) {
		// localconfig.vdf is text but far past a manifest's cap on a heavy account.
		const text = readTextCapped(
			path.join(dir, "localconfig.vdf"),
			MAX_CACHE_BYTES,
		);
		if (!text) continue;
		for (const id of parseHiddenAppIds(text)) out.add(id);
	}
	return out;
};

/**
 * A shortcut's `exe` field as a detect hint. Steam stores it quoted and sometimes with arguments
 * appended, so the leading quoted path is taken when there is one. No usable path yields NO hint
 * rather than a wrong one — a bad `exe` hint would bind the session to the wrong process.
 */
export const detectFromExe = (
	exe: string,
): { detect: { exe: string } } | Record<string, never> => {
	const trimmed = exe.trim();
	if (!trimmed) return {};
	const quoted = trimmed.startsWith('"')
		? trimmed.slice(1).split('"')[0]
		: undefined;
	const first = quoted ?? trimmed.split(" ")[0];
	return first ? { detect: { exe: first } } : {};
};
