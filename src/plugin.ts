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
import * as os from "node:os";
import * as path from "node:path";
import {
	type AccessRequestPath,
	makeCacheStore,
	pluginInfoLayer,
} from "@punktfunk/plugin-kit";
import {
	ART_KINDS,
	type ArtKind,
	confinedJoin,
	defineLibraryPlugin,
	dirAccess,
	fetchJson,
	fileUrl,
	findGridArtFile,
	findLocalArtFile,
	isDir,
	isFile,
	isSteamTool,
	listDir,
	MAX_CACHE_BYTES,
	MAX_MANIFEST_BYTES,
	parseAppManifest,
	parseShortcuts,
	readBytesCapped,
	readTextCapped,
	regQueryValue,
	shortcutGameId,
	steamCdnUrl,
	steamLibraryDirs,
	steamListedLibraries,
	steamRoots,
	steamUserConfigDirs,
} from "@punktfunk/plugin-kit/library";
import {
	AgeRating,
	type Artwork,
	type LauncherAccount,
	type ProviderEntry,
} from "@punktfunk/plugin-kit/wire";
import { Effect, Schema } from "effect";
import { licensedApps } from "./licences.js";

const SteamConfig = Schema.Struct({
	/**
	 * Publish a tile that opens Steam Big Picture (design D4). On by default: it is the couch UI,
	 * and reaching it is most of the point of streaming a Steam machine.
	 */
	bigPicture: Schema.Boolean.annotate({
		title: "Show a Big Picture tile",
		description: "Add a tile that opens Steam Big Picture.",
		default: true,
	}).pipe(
		Schema.withDecodingDefaultKey(Effect.succeed(true), {
			encodingStrategy: "omit",
		}),
	),
	/** Publish a tile that opens the ordinary desktop Steam client. On by default, as every tile. */
	desktopClient: Schema.Boolean.annotate({
		title: "Show a desktop Steam tile",
		description: "Add a tile that opens the normal Steam client window.",
		default: true,
	}).pipe(
		Schema.withDecodingDefaultKey(Effect.succeed(true), {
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
		default: true,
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
		default: true,
	}).pipe(
		Schema.withDecodingDefaultKey(Effect.succeed(true), {
			encodingStrategy: "omit",
		}),
	),
	/**
	 * Skip titles the store lists as VR Only (feature category 54). Off by default. A title the
	 * store lookup has not reached yet stays listed.
	 */
	hideVrOnly: Schema.Boolean.annotate({
		title: "Hide VR-only games",
		description:
			"Skip games Steam lists as VR Only. Games that also play on a screen stay.",
		default: false,
	}).pipe(
		Schema.withDecodingDefaultKey(Effect.succeed(false), {
			encodingStrategy: "omit",
		}),
	),
});

type Config = {
	bigPicture?: boolean;
	desktopClient?: boolean;
	installedGames?: boolean;
	shortcuts?: boolean;
	hideVrOnly?: boolean;
};

/**
 * Steam install roots before `steamapps` existence filtering, including HKLM's custom path. A
 * Windows seat has one: the folder of its own Steam copy, as the kit's `steamRoots` has it.
 */
const steamRootCandidates = (): string[] => {
	const candidates: string[] = [];
	const seat = process.env.PUNKTFUNK_SEAT_STEAM;
	if (process.platform === "win32" && seat) return [path.dirname(seat)];
	if (process.platform === "win32") {
		for (const v of ["ProgramFiles(x86)", "ProgramFiles", "ProgramW6432"]) {
			const pf = process.env[v];
			if (pf) candidates.push(path.join(pf, "Steam"));
		}
		for (const key of [
			"HKLM\\SOFTWARE\\WOW6432Node\\Valve\\Steam",
			"HKLM\\SOFTWARE\\Valve\\Steam",
		]) {
			const install = regQueryValue(key, "InstallPath");
			if (install) candidates.push(install);
		}
	} else {
		const home = os.homedir();
		if (home) {
			candidates.push(
				path.join(home, ".local/share/Steam"),
				path.join(home, ".steam/steam"),
				path.join(home, ".steam/root"),
				path.join(home, ".var/app/com.valvesoftware.Steam/.local/share/Steam"),
				// macOS: Steam.app keeps its data, `steamapps` included, here.
				path.join(home, "Library/Application Support/Steam"),
			);
		}
	}
	return [...new Set(candidates.map((p) => path.resolve(p)))];
};

/**
 * What a closed Steam folder hides, including libraries this sandbox cannot stat. Each root's and
 * library's `steamapps` is asked for by its own files: a whole root or library would rewrite every
 * game file on Windows. A root stats through its parent, so its `steamapps` can be closed behind a
 * root that looks fine. `appcache` holds the packages that licences name. Each account's `config`
 * and `grid`, and each title's `librarycache` folder, are asked for as patterns: one yes per root.
 * A host that does not know patterns refuses them, and shortcuts and local art wait for a root
 * grant there.
 */
export const wantedDirs = (roots = steamRoots()): AccessRequestPath[] => {
	const candidates = steamRootCandidates();
	const libraries = [
		...new Set([...candidates, ...steamListedLibraries(roots)]),
	];
	return [
		...libraries.map((library) => ({
			path: path.join(library, "steamapps"),
			files: true,
		})),
		...candidates.flatMap((root) => [
			{ path: path.join(root, "userdata", "*", "config"), files: true },
			{ path: path.join(root, "userdata", "*", "config", "grid"), files: true },
			{ path: path.join(root, "appcache"), files: true },
			{ path: path.join(root, "appcache", "librarycache", "*"), files: true },
		]),
	];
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

/**
 * Installed titles from every library's `steamapps/appmanifest_*.acf`. First library wins.
 * `installDir` is the manifest's folder under `common`, unless it is absent from disk or escapes.
 */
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
			const common = path.join(steamapps, "common");
			const installDir = m.installdir
				? confinedJoin(common, m.installdir)
				: undefined;
			// A second library's `common` is closed to this sandbox (its grant covers only
			// `steamapps`' own files), so `denied` still names the folder: the Windows host matches
			// a Steam game by this folder alone.
			byAppid.set(m.appid, {
				appid: m.appid,
				name: m.name,
				...(installDir &&
				installDir !== common &&
				dirAccess(installDir) !== "missing"
					? { installDir }
					: {}),
			});
		}
	}
	return byAppid;
};

/**
 * Whether `app` is one of the runtimes and redistributables that Steam installs as apps. Steam
 * starts a compatibility tool, such as Proton, by the `toolmanifest.vdf` in its folder, so every one
 * has it and no game does. The kit's list knows the others, and the tools of a library whose
 * `common` this sandbox can't open.
 */
export const isTool = (app: {
	appid: number;
	name: string;
	installDir?: string;
}): boolean =>
	isSteamTool(app.appid, app.name) ||
	(app.installDir !== undefined &&
		isFile(path.join(app.installDir, "toolmanifest.vdf")));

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
	if (cfg.desktopClient !== false) {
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

/** What Steam's store knows about an app: hashed art URLs and metadata. Cached per appid. */
const StoreItem = Schema.Struct({
	portrait: Schema.optionalKey(Schema.String),
	hero: Schema.optionalKey(Schema.String),
	header: Schema.optionalKey(Schema.String),
	description: Schema.optionalKey(Schema.String),
	developer: Schema.optionalKey(Schema.String),
	publisher: Schema.optionalKey(Schema.String),
	release_year: Schema.optionalKey(Schema.Number),
	/** By the host's names. A host that knows no ratings ignores them. */
	age_ratings: Schema.optionalKey(Schema.Array(Schema.String)),
	vr_only: Schema.optionalKey(Schema.Boolean),
});
export type StoreItem = typeof StoreItem.Type;

/** Steam's "VR Only" feature category. 53 is "VR Supported", which also plays on a screen. */
const VR_ONLY_CATEGORY = 54;

const ASSETS = "https://shared.fastly.steamstatic.com/store_item_assets/";

const at = (x: unknown, ...keys: string[]): unknown =>
	keys.reduce<unknown>(
		(o, k) =>
			o !== null && typeof o === "object"
				? (o as Record<string, unknown>)[k]
				: undefined,
		x,
	);
const str = (x: unknown): string | undefined =>
	typeof x === "string" && x.trim() !== "" ? x.trim() : undefined;

/**
 * One `IStoreBrowseService/GetItems` item → its appid and {@link StoreItem}. Art comes from the
 * item's own asset paths, which carry the per-asset hash the flat CDN URL lacks — why that URL
 * 404s for a recently updated title.
 */
export const storeItemOf = (
	it: unknown,
): readonly [number, StoreItem] | undefined => {
	const appid = at(it, "appid");
	if (typeof appid !== "number") return undefined;
	const fmt = str(at(it, "assets", "asset_url_format"));
	const asset = (k: string) => {
		const file = str(at(it, "assets", k));
		return fmt && file
			? ASSETS + fmt.replace(/\$\{FILENAME\}/, file)
			: undefined;
	};
	const names = (k: string) => {
		const xs = at(it, "basic_info", k);
		return Array.isArray(xs)
			? xs
					.map((x) => str(at(x, "name")))
					.filter((n) => n !== undefined)
					.join(", ")
			: "";
	};
	const portrait = asset("library_capsule_2x") ?? asset("library_capsule");
	const hero = asset("library_hero");
	const header = asset("header");
	const description = str(at(it, "basic_info", "short_description"));
	const developer = names("developers");
	const publisher = names("publishers");
	const released =
		Number(at(it, "release", "original_release_date")) ||
		Number(at(it, "release", "steam_release_date")) ||
		0;
	const year = released > 0 ? new Date(released * 1000).getUTCFullYear() : 0;
	const features = at(it, "categories", "feature_categoryids");
	const vrOnly = Array.isArray(features) && features.includes(VR_ONLY_CATEGORY);
	return [
		appid,
		{
			...(portrait ? { portrait } : {}),
			...(hero ? { hero } : {}),
			...(header ? { header } : {}),
			...(description ? { description } : {}),
			...(developer ? { developer } : {}),
			...(publisher ? { publisher } : {}),
			...(year > 1970 ? { release_year: year } : {}),
			...(vrOnly ? { vr_only: true } : {}),
		},
	];
};

/**
 * Lay a store item over an entry. A local file (the user's grid override, Steam's own cache)
 * still wins; the store's hashed URL replaces only the flat CDN guess. `vr_only` is a filter
 * input, not entry metadata.
 */
export const withStoreItem = (
	e: ProviderEntry,
	item: StoreItem | undefined,
): ProviderEntry => {
	if (!item) return e;
	const {
		portrait,
		hero,
		header,
		vr_only: _vrOnly,
		age_ratings: ages,
		...meta
	} = item;
	const age_ratings = ages?.filter(Schema.is(AgeRating));
	const art: Record<string, string | null | undefined> = { ...e.art };
	for (const [k, v] of Object.entries({ portrait, hero, header })) {
		if (v && !String(art[k] ?? "").startsWith("file:")) art[k] = v;
	}
	return {
		...e,
		art: art as Artwork,
		...meta,
		...(age_ratings?.length ? { age_ratings } : {}),
	};
};

/** Appids whose lookup failed in this process: retried after a restart, not on every poll. */
const failed = new Set<number>();

/** Steam's `agency` ids for the boards the host knows. 17 is Steam's own German rating, no board's. */
const BOARDS: Readonly<Record<number, string>> = {
	1: "ESRB",
	2: "PEGI",
	4: "USK",
};

/**
 * The age ratings in `items` by appid, named as the host names them (`PEGI 12`). Steam answers
 * with one rating per item, the asked country's, so `items` holds an app once per country.
 */
export const ratingsOf = (
	items: ReadonlyArray<unknown>,
): Map<number, string[]> => {
	const out = new Map<number, string[]>();
	for (const it of items) {
		const appid = at(it, "appid");
		const board = BOARDS[Number(at(it, "game_rating", "agency"))];
		const rating = str(at(it, "game_rating", "rating"))?.toUpperCase();
		if (typeof appid !== "number" || !board || !rating) continue;
		const name = `${board} ${rating === "E10" ? "E10+" : rating}`;
		const had = out.get(appid) ?? [];
		if (!had.includes(name)) out.set(appid, [...had, name]);
	}
	return out;
};

/** One keyless store request for up to 50 appids, as `country` sees them. */
const getItems = (
	appids: readonly number[],
	country: string,
	dataRequest: Readonly<Record<string, true>>,
) =>
	fetchJson(
		`https://api.steampowered.com/IStoreBrowseService/GetItems/v1/?input_json=${encodeURIComponent(
			JSON.stringify({
				ids: appids.map((appid) => ({ appid })),
				context: { language: "english", country_code: country },
				data_request: { ...dataRequest, include_ratings: true },
			}),
		)}`,
	).pipe(
		Effect.map((v): ReadonlyArray<unknown> => {
			const items = at(v, "response", "store_items");
			return Array.isArray(items) ? items : [];
		}),
	);

/**
 * What the store knows about up to 50 appids. The US answer carries ESRB, the British one PEGI,
 * the German one USK. An app the store omits is cached empty; a failed request caches none of them.
 */
const lookup = (appids: readonly number[]) =>
	Effect.all([
		getItems(appids, "US", {
			include_assets: true,
			include_basic_info: true,
			include_release: true,
		}),
		getItems(appids, "GB", {}),
		getItems(appids, "DE", {}),
	]).pipe(
		Effect.map((answers) => {
			const found = new Map(
				answers[0].map(storeItemOf).filter((x) => x !== undefined),
			);
			const ratings = ratingsOf(answers.flat());
			return appids.map((id): readonly [string, StoreItem] => {
				const ages = ratings.get(id);
				return [
					String(id),
					{ ...found.get(id), ...(ages ? { age_ratings: ages } : {}) },
				];
			});
		}),
		Effect.catch(() =>
			Effect.sync(() => {
				for (const id of appids) failed.add(id);
				return [];
			}),
		),
	);

/** Installed titles and shortcuts from disk, before the store lookup. */
const scanLocal = (cfg: Config): ProviderEntry[] => {
	const roots = steamRoots();
	const configDirs = steamUserConfigDirs(roots);
	const accounts = steamAccounts(configDirs);
	const out: ProviderEntry[] = [];

	const installed =
		cfg.installedGames === false
			? []
			: installedApps(steamLibraryDirs(roots)).values();
	for (const app of installed) {
		if (isTool(app)) continue;
		out.push({
			external_id: String(app.appid),
			title: app.name,
			launch: { kind: "steam_appid", value: String(app.appid) },
			art: artFor(app.appid, roots, configDirs),
			// The appid alone is authoritative on Linux — Steam wraps every launch, native or
			// Proton, in a reaper whose lifetime is exactly the game's. Windows has no reaper to
			// watch, so the install dir is what its matcher keys off.
			detect: {
				steam_appid: app.appid,
				...(app.installDir ? { install_dir: app.installDir } : {}),
			},
			platform: "PC",
		});
	}

	const games = out.flatMap((e) =>
		forAccounts(e, playersOf(Number(e.external_id), accounts), accounts),
	);
	return cfg.shortcuts === false
		? games
		: [...games, ...shortcutEntries(roots, accounts)];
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
		Effect.gen(function* () {
			const entries = scanLocal(cfg);
			const cache = yield* makeCacheStore({
				schema: Schema.Record(Schema.String, StoreItem),
				empty: {},
				// Versioned: entries cached before `age_ratings` existed would never be fetched again.
				fileName: "store-v3.json",
			}).pipe(Effect.provide(pluginInfoLayer({ name: "steam" })));
			const known = yield* cache.get;
			// A shortcut's appid has the high bit set and is never a store app.
			const missing = entries
				.filter((e) => e.launch?.kind === "steam_appid")
				.map((e) => Number(e.external_id))
				.filter(
					(id) =>
						id > 0 && id < 2 ** 31 && !(String(id) in known) && !failed.has(id),
				);
			const batches: number[][] = [];
			for (let i = 0; i < missing.length; i += 50) {
				batches.push(missing.slice(i, i + 50));
			}
			const fetched = (yield* Effect.forEach(batches, lookup)).flat();
			const found = Object.fromEntries(fetched);
			if (fetched.length > 0) {
				yield* cache.update((c) => ({ ...c, ...found })).pipe(Effect.ignore);
			}
			const all = { ...known, ...found };
			return entries
				.filter((e) => !(cfg.hideVrOnly && all[e.external_id]?.vr_only))
				.map((e) => withStoreItem(e, all[e.external_id]));
		}),

	accounts: () =>
		Effect.sync(() => reportedAccounts(steamAccounts(steamUserConfigDirs()))),

	launchers: launcherEntries,

	wants: () => wantedDirs(),

	// Steam rewrites a library's steamapps dir on install/remove/update, and shortcuts.vdf when the
	// user adds a non-Steam game.
	watchDirs: (_cfg) => [
		...steamLibraryDirs(),
		...steamUserConfigDirs().filter(isDir),
	],
});

/** One `userdata/<id>`: an account that signed in to Steam here, and what is its own. */
export interface SteamAccount {
	readonly id: string;
	/** Its Steam name, or its id while Steam has not written one. */
	readonly name: string;
	/** Its `config` folders, one per Steam install it signed in to. */
	readonly configDirs: readonly string[];
	readonly shortcuts: ReturnType<typeof parseShortcuts>;
	/** The appids it hides. */
	readonly hidden: ReadonlySet<number>;
	/** The store apps it can play, own and family-shared. Absent when Steam's files don't say. */
	readonly apps?: ReadonlySet<number>;
}

/**
 * The accounts of `configDirs`, each `<root>/userdata/<id>/config`. `userdata/0`, Steam's folder
 * for nobody signed in, counts only while it holds shortcuts.
 */
export const steamAccounts = (
	configDirs: readonly string[],
): SteamAccount[] => {
	const byId = new Map<string, string[]>();
	for (const dir of configDirs) {
		const id = path.basename(path.dirname(dir));
		byId.set(id, [...(byId.get(id) ?? []), dir]);
	}
	const all = [...byId].map(([id, dirs]) => {
		// Text, but far past a manifest's cap on a heavy account.
		const configs = dirs.map(
			(d) =>
				readTextCapped(path.join(d, "localconfig.vdf"), MAX_CACHE_BYTES) ?? "",
		);
		const shortcuts = dirs.flatMap((d) => {
			const buf = readBytesCapped(
				path.join(d, "shortcuts.vdf"),
				MAX_CACHE_BYTES,
			);
			return buf ? parseShortcuts(buf) : [];
		});
		const licensed = dirs.flatMap((d) => {
			const appcache = path.join(d, "..", "..", "..", "appcache");
			const apps = licensedApps(
				path.join(d, "licensecache"),
				path.join(appcache, "packageinfo.vdf"),
				Number(id),
			);
			return apps ? [apps] : [];
		});
		return {
			id,
			name: configs.map(parsePersonaName).find((n) => n !== undefined) ?? id,
			configDirs: dirs,
			shortcuts,
			hidden: new Set([
				...configs.flatMap(parseHiddenAppIds),
				...shortcuts.filter((sc) => sc.hidden).map((sc) => sc.appid),
			]),
			// Nobody signed in has no licence.
			...(licensed.length > 0 || id === "0"
				? { apps: new Set(licensed.flatMap((apps) => [...apps])) }
				: {}),
		};
	});
	return all.filter((a) => a.id !== "0" || a.shortcuts.length > 0);
};

/** What the console offers per profile. */
export const reportedAccounts = (
	accounts: readonly SteamAccount[],
): LauncherAccount[] =>
	accounts.filter((a) => a.id !== "0").map(({ id, name }) => ({ id, name }));

/** The account's own name in its `localconfig.vdf`; friends' names are under other keys. */
export const parsePersonaName = (text: string): string | undefined =>
	/"PersonaName"\s+"((?:[^"\\]|\\.)*)"/
		.exec(text)?.[1]
		?.replace(/\\(.)/g, "$1")
		.trim() || undefined;

/**
 * The accounts that can play the installed game `appid`. One whose licences are unknown counts,
 * and a game nobody has a licence for stays on every account: neither may lose a game.
 */
export const playersOf = (
	appid: number,
	accounts: readonly SteamAccount[],
): readonly SteamAccount[] => {
	const has = accounts.filter((a) => a.apps?.has(appid) ?? true);
	return has.length > 0 ? has : accounts;
};

/**
 * `e`, which the accounts in `has` have, tagged where `all` of them differ; nothing when every
 * one that has it hides it. The host leaves a tagged title out per profile.
 */
export const forAccounts = (
	e: ProviderEntry,
	has: readonly SteamAccount[],
	all: readonly SteamAccount[],
): ProviderEntry[] => {
	const hides = has.filter((a) => a.hidden.has(Number(e.external_id)));
	if (has.length > 0 && hides.length === has.length) return [];
	return [
		{
			...e,
			...(has.length < all.length ? { accounts: has.map((a) => a.id) } : {}),
			...(hides.length > 0 ? { hidden_by: hides.map((a) => a.id) } : {}),
		},
	];
};

/**
 * Non-Steam shortcuts of every account, each once, with the art of the accounts that have it.
 * They have no `appmanifest`, so the manifest walk cannot see them.
 *
 * The launch value is the **64-bit** `rungameid` composition, NOT the 32-bit appid: handing
 * `rungameid` the bare appid does not launch a shortcut.
 */
export const shortcutEntries = (
	roots: readonly string[],
	accounts: readonly SteamAccount[],
): ProviderEntry[] => {
	const seen = new Set<number>();
	return accounts
		.flatMap((a) => a.shortcuts)
		.flatMap((sc) => {
			if (seen.has(sc.appid)) return [];
			seen.add(sc.appid);
			const has = accounts.filter((a) =>
				a.shortcuts.some((own) => own.appid === sc.appid),
			);
			return forAccounts(
				{
					external_id: String(sc.appid),
					title: sc.name,
					launch: { kind: "steam_appid", value: shortcutGameId(sc.appid) },
					art: artFor(
						sc.appid,
						roots,
						has.flatMap((a) => a.configDirs),
					),
					// Steam's stored target is quoted and may carry trailing arguments; the exe is the
					// only detect signal a shortcut has, and the host does not own its process.
					...detectFromExe(sc.exe),
					platform: "PC",
				},
				has,
				accounts,
			);
		});
};

const HIDDEN_COLLECTION_KEY = "user-collections.hidden";

/**
 * The appids in one `localconfig.vdf`'s hidden collection.
 *
 * Hiding a store game or a shortcut adds its appid to this collection. The client keeps it in a
 * database a plugin can't read and mirrors it here when it syncs, so a hide made while Steam runs
 * lands a while later; `watchDirs` covers the folder, and the write rescans.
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
