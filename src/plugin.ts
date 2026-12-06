// The Epic Games Store library source: your installed Epic titles, in the host's library.
//
// Two launchers keep two records of installed games, and a box may hold both: the classic one's
// `Data/Manifests/*.item` (Windows, macOS) and the new one's `com.epicgames.eglv2/installations.jsonl`
// (Windows, Linux, macOS). Both name a game by the same app name, so one both report is one entry.
//
// The launch value is the `namespace:catalogItemId:appName` triple of kind `epic`; the host turns it
// into a `com.epicgames.launcher://` link, so this plugin never builds a command line (D1). The
// store claim, sync engine, `__config` and CLI verbs come from `defineLibraryPlugin`.
//
// On Windows the runner is LocalService: it reads `%ProgramData%`, and each profile's new-launcher
// folder through the manifest's `files` grant. On Linux and macOS it is the user.
import * as os from "node:os";
import * as path from "node:path";
import type { AccessRequestPath } from "@punktfunk/plugin-kit";
import {
	confinedJoin,
	defineLibraryPlugin,
	dirAccess,
	isDir,
	isFile,
	listDir,
	MAX_CACHE_BYTES,
	MAX_MANIFEST_BYTES,
	readBytesCapped,
	readJsonCapped,
	readTextCapped,
} from "@punktfunk/plugin-kit/library";
import type { Artwork, ProviderEntry } from "@punktfunk/plugin-kit/wire";
import { Effect, Schema } from "effect";

const EpicConfig = Schema.Struct({
	/**
	 * Where the Epic launcher keeps its machine-wide data, when it isn't in the standard place.
	 * Annotated because the console's generic settings form derives its label and help from exactly
	 * these.
	 */
	dataDir: Schema.optionalKey(
		Schema.String.annotate({
			title: "Epic data folder",
			description:
				"Absolute path to Epic's Data directory. Leave empty to find it automatically.",
		}),
	),
	/**
	 * Publish a tile that opens the Epic launcher itself (design D4). On by default; a host older
	 * than 0.38 refuses the whole sync over it, so the catalog's `minHost` must stay at 0.38+.
	 */
	launcher: Schema.Boolean.annotate({
		title: "Show an Epic launcher tile",
		description: "Add a tile that opens the Epic launcher itself.",
		default: true,
	}).pipe(
		Schema.withDecodingDefaultKey(Effect.succeed(true), {
			encodingStrategy: "omit",
		}),
	),
});

/**
 * The classic launcher's Data folder: `%ProgramData%\Epic\EpicGamesLauncher\Data`, machine-wide
 * and readable as LocalService, or the same folder in a Mac user's Application Support. Linux
 * never had the classic launcher.
 */
export const defaultDataDir = (
	platform: string = process.platform,
	home: string = os.homedir(),
): string | undefined =>
	platform === "darwin"
		? path.join(home, "Library/Application Support/Epic/EpicGamesLauncher/Data")
		: platform === "win32"
			? path.join(
					process.env.ProgramData ?? "C:\\ProgramData",
					"Epic",
					"EpicGamesLauncher",
					"Data",
				)
			: undefined;

/** A variable by name in any case, as Windows reads `%programdata%`. */
const envValue = (name: string): string | undefined =>
	process.env[name] ??
	Object.entries(process.env).find(
		([k]) => k.toLowerCase() === name.toLowerCase(),
	)?.[1];

/** `%NAME%` becomes that environment variable; one that isn't set stays as typed. */
export const expandEnv = (p: string): string =>
	p.replace(/%([^%]+)%/g, (whole, name: string) => envValue(name) ?? whole);

/** The configured Data folder with its `%VARS%` expanded, else the standard one. */
const dataDir = (cfg: { dataDir?: string }): string | undefined =>
	cfg.dataDir?.trim() ? expandEnv(cfg.dataDir.trim()) : defaultDataDir();

/** What the new launcher names its data folder on every OS. */
const LAUNCHER_DATA = "com.epicgames.eglv2";

/**
 * The new launcher's data folders. Windows: one per profile, as the runner's own `%LocalAppData%`
 * holds nothing. Linux: the XDG data home, which the sandbox passes on. macOS: Application Support.
 */
export const launcherRoots = (
	platform: string = process.platform,
	home: string = os.homedir(),
	env: NodeJS.ProcessEnv = process.env,
): string[] => {
	if (platform === "win32") {
		// `C:` plus `Users` alone would be a drive-relative path.
		const users = path.join(`${env.SystemDrive ?? "C:"}${path.sep}`, "Users");
		return listDir(users)
			.filter((user) => isDir(path.join(users, user)))
			.map((user) => path.join(users, user, "AppData", "Local", LAUNCHER_DATA));
	}
	if (platform === "darwin") {
		return [path.join(home, "Library", "Application Support", LAUNCHER_DATA)];
	}
	const xdg = env.XDG_DATA_HOME;
	const data =
		xdg && path.isAbsolute(xdg) ? xdg : path.join(home, ".local", "share");
	return [path.join(data, LAUNCHER_DATA)];
};

/** One `.item` manifest, in the fields this reads. */
interface Manifest {
	readonly AppName?: string;
	readonly DisplayName?: string;
	readonly InstallLocation?: string;
	readonly LaunchExecutable?: string;
	readonly CatalogNamespace?: string;
	readonly CatalogItemId?: string;
	readonly AppCategories?: string[];
}

/**
 * Map one `.item` manifest to an entry, or `undefined` if it isn't a launchable game.
 *
 * The filter excludes rather than matching `games`, which drops legitimate titles: `UE_*` engine
 * components, a DLC/addon unless it is `addons/launchable`, and anything Epic files as `hidden`
 * (a game's content pack, such as "LEGO Fortnite content", which the launcher shows no tile for).
 */
export const entryFromManifest = (
	m: Manifest,
	items: ReadonlyMap<string, CatalogItem>,
): ProviderEntry | undefined => {
	const appName = m.AppName;
	if (!appName) return undefined;
	if (appName.startsWith("UE_")) return undefined; // an engine component, not a game

	const cats = m.AppCategories ?? [];
	if (cats.includes("hidden")) return undefined;
	if (cats.includes("addons") && !cats.includes("addons/launchable")) {
		return undefined; // non-launchable DLC
	}

	// Drop stale records whose install dir is gone. One this sandbox may not read stays: the
	// host launches through Epic and watches the folder itself.
	const install = m.InstallLocation;
	if (!install || dirAccess(install) === "missing") return undefined;

	const namespace = m.CatalogNamespace ?? "";
	const catalog = m.CatalogItemId ?? "";
	const item = items.get(catalog);
	// The robust launch form is the namespace:catalogItemId:appName triple; fall back to the bare
	// appName when those ids are absent (some manifests lack them) — never drop the launch entirely.
	const value =
		namespace && catalog ? `${namespace}:${catalog}:${appName}` : appName;

	// The manifest's own `LaunchExecutable` is exact when it is really there; the install dir covers
	// the rest. Epic hands off to its launcher, so the host never owns the game's process and this
	// hint is what keeps the session tied to the game rather than to the shim.
	const exe = m.LaunchExecutable
		? path.join(install, m.LaunchExecutable)
		: undefined;
	const detect =
		exe && isFile(exe)
			? { exe, install_dir: install }
			: { install_dir: install };

	return {
		// The host composes `epic:<external_id>` — byte-identical to the built-in scanner.
		external_id: appName,
		title: m.DisplayName ?? appName,
		launch: { kind: "epic", value },
		...(item?.art ? { art: item.art } : {}),
		detect,
		platform: "PC",
		...(item?.description ? { description: item.description } : {}),
		...(item?.developer ? { developer: item.developer } : {}),
	};
};

const ID = /^[A-Za-z0-9._-]+$/;
const str = (v: unknown): string | undefined =>
	typeof v === "string" && v ? v : undefined;

/**
 * The records `installations.jsonl` still holds. The log is append-only: a later line for the same
 * `installationId` replaces the earlier one, and a `deleted` line removes it. The header line
 * carries no id and falls out.
 */
export const liveInstallations = (text: string): Record<string, unknown>[] => {
	const live = new Map<string, Record<string, unknown>>();
	for (const line of text.split("\n")) {
		let rec: unknown;
		try {
			rec = JSON.parse(line);
		} catch {
			continue;
		}
		if (typeof rec !== "object" || rec === null) continue;
		const r = rec as Record<string, unknown>;
		const id = str(r.installationId);
		if (!id) continue;
		if (r.deleted === true) live.delete(id);
		else live.set(id, r);
	}
	return [...live.values()];
};

/**
 * Whether a folder that reads as missing is gone. Inside the Linux sandbox it may only be unbound:
 * there a folder the sandbox doesn't bind reads as missing. Windows and macOS refuse it instead.
 */
export const missingProvesGone = (
	platform: string = process.platform,
	env: NodeJS.ProcessEnv = process.env,
): boolean => !(platform === "linux" && env.PUNKTFUNK_MGMT_UNIX);

/**
 * Map one new-launcher record to an entry, or `undefined` if it isn't a launchable game.
 * `artifactId` is the classic app name, so the id and launch value match a classic manifest's.
 * The record names no title: the catalog does, and without it the install folder stands in.
 */
export const entryFromInstallation = (
	r: Record<string, unknown>,
	items: ReadonlyMap<string, CatalogItem>,
	missingIsGone: boolean = missingProvesGone(),
): ProviderEntry | undefined => {
	const app = str(r.artifactId);
	const dir = str(r.dir);
	if (!app || !dir || !ID.test(app) || app.startsWith("UE_")) return undefined;
	// Still installing or updating, an add-on to another install, or a Fab asset.
	if (r.complete !== true || r.isFab === true || str(r.parentInstallationId)) {
		return undefined;
	}
	// The launcher leaves a record whose folder is gone. One the sandbox may not see stays.
	if (missingIsGone && dirAccess(dir) === "missing") return undefined;

	const ns = str(r.namespace);
	const cat = str(r.itemId);
	// The file is user-writable and the value becomes a URI: anything off the charset is dropped.
	const value =
		ns && cat && ID.test(ns) && ID.test(cat) ? `${ns}:${cat}:${app}` : app;
	const rel = str(r.launchExecutable);
	const exe = rel ? confinedJoin(dir, rel) : undefined;
	const item = cat ? items.get(cat) : undefined;

	return {
		external_id: app,
		title: item?.title ?? path.basename(dir),
		launch: { kind: "epic", value },
		...(item?.art ? { art: item.art } : {}),
		detect:
			exe && isFile(exe) ? { exe, install_dir: dir } : { install_dir: dir },
		platform: "PC",
		...(item?.description ? { description: item.description } : {}),
		...(item?.developer ? { developer: item.developer } : {}),
	};
};

/** One entry per id, the first kept: a classic manifest names its game, so it goes first. */
export const firstPerId = (entries: ProviderEntry[]): ProviderEntry[] => {
	const seen = new Set<string>();
	return entries.filter(
		(e) => !seen.has(e.external_id) && seen.add(e.external_id),
	);
};

/**
 * The classic launcher's `catcache.bin` → catalogItemId → title, art and metadata.
 *
 * Best-effort: the format is reverse-engineered and can lag a fresh install, so every failure
 * yields an empty map and titles show no art. Size-capped before the base64 and JSON decodes each
 * copy it: a local unprivileged user can plant a file in Epic's Users-writable data folder.
 */
export const catalogIndex = (catcache: string): Map<string, CatalogItem> => {
	const raw = readBytesCapped(catcache, MAX_CACHE_BYTES);
	if (!raw) return new Map();

	let items: unknown;
	try {
		// `raw` is a Uint8Array whose CONTENT is base64 text — and `Uint8Array.toString()` takes no
		// encoding (that is a Buffer method), so it has to be wrapped before either decode.
		const b64 = Buffer.from(raw).toString("utf8");
		items = JSON.parse(Buffer.from(b64, "base64").toString("utf8"));
	} catch {
		return new Map();
	}
	return indexItems(Array.isArray(items) ? items : []);
};

/**
 * The new launcher's `cache/prod/catalog-cache.json` → catalogItemId → title, art and metadata.
 * Plain JSON, `{ items: { <key>: { item } } }`, kept for the whole library. Each `item` has the
 * fields a `catcache.bin` item has, so both read alike; it is keyed by its own `id`.
 */
export const launcherCatalogIndex = (
	file: string,
): Map<string, CatalogItem> => {
	const cache = readJsonCapped<{ items?: unknown }>(file, MAX_CACHE_BYTES);
	const items = cache?.items;
	if (typeof items !== "object" || items === null) return new Map();
	return indexItems(
		Object.values(items).map((e) =>
			typeof e === "object" && e !== null ? (e as { item?: unknown }).item : e,
		),
	);
};

/** Catalog items → their id → what a tile shows of them. Anything that isn't one is skipped. */
const indexItems = (items: readonly unknown[]): Map<string, CatalogItem> => {
	const map = new Map<string, CatalogItem>();
	for (const raw of items) {
		if (typeof raw !== "object" || raw === null) continue;
		const item = raw as Record<string, unknown>;
		const cat = (item.id ?? item.catalogItemId) as string | undefined;
		if (typeof cat !== "string") continue;

		const url: Record<string, string> = {};
		const images = Array.isArray(item.keyImages) ? item.keyImages : [];
		for (const img of images as Array<Record<string, unknown>>) {
			const ty = img.type;
			const u = img.url;
			if (typeof ty !== "string" || typeof u !== "string") continue;
			// Only http(s): the value is rendered by clients, and a `file:`/`data:` URL from a
			// community-parsed cache has no business reaching them.
			if (!u.startsWith("http://") && !u.startsWith("https://")) continue;
			url[ty] ??= u;
		}
		// Tall box art is the poster; wide box art doubles as the header a client falls back to.
		// Absent slots are OMITTED, never undefined (`optionalKey` on the wire).
		const portrait = url.DieselGameBoxTall ?? url.OfferImageTall;
		const hero = url.DieselGameBox;
		const logo = url.DieselGameBoxLogo;
		const header =
			url.DieselStoreFrontWide ?? url.OfferImageWide ?? url.DieselGameBox;
		const art: Artwork = {
			...(portrait ? { portrait } : {}),
			...(hero ? { hero } : {}),
			...(logo ? { logo } : {}),
			...(header ? { header } : {}),
		};
		const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");
		// Utilities often carry their own title as the description, which says nothing.
		const description =
			text(item.description) === text(item.title) ? "" : text(item.description);
		const developer = text(item.developer);
		const title = text(item.title);
		if (Object.keys(art).length === 0 && !description && !developer && !title) {
			continue;
		}
		map.set(cat, {
			...(Object.keys(art).length > 0 ? { art } : {}),
			...(description ? { description } : {}),
			...(developer ? { developer } : {}),
			...(title ? { title } : {}),
		});
	}
	return map;
};

/** What a launcher's catalog cache knows about one catalog item. */
export interface CatalogItem {
	readonly art?: Artwork;
	readonly description?: string;
	readonly developer?: string;
	readonly title?: string;
}

/** The tile that opens the Epic launcher itself (design D4), unless `launcher` is switched off. */
export const launcherEntries = (cfg: {
	launcher?: boolean;
}): ProviderEntry[] =>
	cfg.launcher !== false
		? [
				{
					// An app name cannot hold `:` and still launch, so this cannot collide with one.
					external_id: "launcher:epic",
					title: "Epic Games Launcher",
					role: "launcher",
					icon: "epic",
					launch: { kind: "launcher_ui", value: "epic" },
					platform: "PC",
				},
			]
		: [];

/** The new launcher's catalog cache, below its data folder. */
const CATALOG_DIR = path.join("cache", "prod");

/**
 * Every installed title of both launchers: the classic Data folder's manifests, then each new
 * launcher folder's log. `denied` names a new launcher folder that exists but may not be read.
 */
export const scanLaunchers = (
	classic: string | undefined,
	roots: readonly string[],
): { entries: ProviderEntry[]; denied: string[] } => {
	// Each catalog parsed ONCE for the whole scan, not per title.
	const items = new Map(
		classic ? catalogIndex(path.join(classic, "Catalog", "catcache.bin")) : [],
	);
	for (const root of roots) {
		const file = path.join(root, CATALOG_DIR, "catalog-cache.json");
		for (const [id, item] of launcherCatalogIndex(file)) items.set(id, item);
	}
	const out: ProviderEntry[] = [];
	for (const name of classic ? listDir(path.join(classic, "Manifests")) : []) {
		if (!name.endsWith(".item")) continue;
		// `.item` manifests are small JSON; the cap keeps a planted giant from OOMing us.
		const m = readJsonCapped<Manifest>(
			path.join(classic as string, "Manifests", name),
			MAX_MANIFEST_BYTES,
		);
		if (!m) continue;
		const entry = entryFromManifest(m, items);
		if (entry) out.push(entry);
	}
	const denied: string[] = [];
	for (const root of roots) {
		const log = readTextCapped(
			path.join(root, "installations.jsonl"),
			MAX_CACHE_BYTES,
		);
		if (log === undefined) {
			if (dirAccess(root) === "denied") denied.push(root);
			continue;
		}
		for (const r of liveInstallations(log)) {
			const entry = entryFromInstallation(r, items);
			if (entry) out.push(entry);
		}
	}
	return { entries: firstPerId(out), denied };
};

/**
 * Is either launcher here? A folder the sandbox may not open still means it is; only a missing one
 * means it is not. A closed Manifests folder is logged, since the console cannot tell it from absent.
 */
export const detectLauncher = (
	cfg: { dataDir?: string },
	roots: readonly string[] = launcherRoots(),
): Effect.Effect<boolean> =>
	Effect.gen(function* () {
		const data = dataDir(cfg);
		const manifests = data && path.join(data, "Manifests");
		const access = manifests ? dirAccess(manifests) : "missing";
		if (access === "denied") {
			yield* Effect.logWarning(
				`the plugin runner can't open the Epic manifests folder ${manifests}`,
			);
		}
		return (
			access !== "missing" ||
			roots.some((root) => dirAccess(root) !== "missing")
		);
	});

export const plugin = defineLibraryPlugin({
	// One string: plugin id, provider id, store claim, and the id of the built-in scanner this
	// replaces — matching the package and repo names too.
	name: "epic",
	title: "Epic Games Launcher",
	configSchema: EpicConfig,

	detect: (cfg) => detectLauncher(cfg),

	scan: (cfg) =>
		Effect.gen(function* () {
			const { entries, denied } = scanLaunchers(dataDir(cfg), launcherRoots());
			for (const root of denied) {
				yield* Effect.logWarning(
					`the plugin runner can't open the Epic launcher folder ${root}`,
				);
			}
			return entries;
		}),

	launchers: launcherEntries,

	// The files of each new launcher folder and of its catalog, nothing below: the manifest names
	// the usual ones, and this asks for one a moved XDG data home put elsewhere.
	wants: (): AccessRequestPath[] =>
		launcherRoots().flatMap((root) => [
			{ path: root, files: true },
			{ path: path.join(root, CATALOG_DIR), files: true },
		]),

	// Epic rewrites the manifest dir, and the new launcher its log, when a game is installed,
	// removed or updated. The new launcher's folder also holds a Wine prefix per game on Linux,
	// so it is watched without what is below it.
	watchDirs: (cfg) => {
		const data = dataDir(cfg);
		const manifests = data && path.join(data, "Manifests");
		return [
			...(manifests && isDir(manifests) ? [manifests] : []),
			...launcherRoots()
				.filter(isDir)
				.map((root) => ({ path: root, recursive: false as const })),
		];
	},
});
