// The Epic Games Store library source: your installed Epic titles, in the host's library.
//
// Everything below `scan` is Epic-specific parsing. Everything else — claiming the `epic` store so
// these entries keep the ids the host's own scanner gave them, the sync engine, the `__config`
// surface the console renders settings from, the console registration, and the `detect` / `scan` /
// `parity` / `uninstall` CLI verbs — comes from `defineLibraryPlugin`.
//
// Ported from the host's in-tree scanner (crates/punktfunk-host/src/library/epic.rs). The launch
// VALUE (the `namespace:catalogItemId:appName` triple) and the `epic` launch kind are unchanged:
// the host still owns turning that into a `com.epicgames.launcher://` URI, so this plugin never
// constructs a command line (D1).
//
// Runs under the plugin runner's principal — NT AUTHORITY\LocalService on Windows, where everything
// read here lives under `%ProgramData%`, verified readable as LocalService on hardware
// (2026-08-06); nothing reaches for HKCU or a user profile, neither of which that principal can see.
// On macOS the runner is the user, and Epic's data is in their Application Support.
import * as os from "node:os";
import * as path from "node:path";
import {
	defineLibraryPlugin,
	dirAccess,
	isDir,
	isFile,
	listDir,
	MAX_CACHE_BYTES,
	MAX_MANIFEST_BYTES,
	readBytesCapped,
	readJsonCapped,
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
 * `%ProgramData%\Epic\EpicGamesLauncher\Data`, machine-wide and readable as LocalService. On
 * macOS the launcher keeps the same folder in the user's Application Support.
 */
export const defaultDataDir = (
	platform: string = process.platform,
	home: string = os.homedir(),
): string =>
	platform === "darwin"
		? path.join(home, "Library/Application Support/Epic/EpicGamesLauncher/Data")
		: path.join(
				process.env.ProgramData ?? "C:\\ProgramData",
				"Epic",
				"EpicGamesLauncher",
				"Data",
			);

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
const dataDir = (cfg: { dataDir?: string }): string =>
	cfg.dataDir?.trim() ? expandEnv(cfg.dataDir.trim()) : defaultDataDir();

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

/**
 * `catcache.bin` → catalogItemId → art (from each item's `keyImages`) and a little metadata.
 *
 * Best-effort by design: the format is community-reverse-engineered and can lag a fresh install, so
 * every failure path yields an empty map and titles simply show no art. Size-capped before the
 * base64 and JSON decodes each make another copy — a local unprivileged user can plant a file under
 * Epic's Users-writable data dir, and this runs on the host (security-review 2026-06-28 S4).
 */
export const catalogIndex = (catcache: string): Map<string, CatalogItem> => {
	const map = new Map<string, CatalogItem>();
	const raw = readBytesCapped(catcache, MAX_CACHE_BYTES);
	if (!raw) return map;

	let items: unknown;
	try {
		// `raw` is a Uint8Array whose CONTENT is base64 text — and `Uint8Array.toString()` takes no
		// encoding (that is a Buffer method), so it has to be wrapped before either decode.
		const b64 = Buffer.from(raw).toString("utf8");
		items = JSON.parse(Buffer.from(b64, "base64").toString("utf8"));
	} catch {
		return map;
	}
	if (!Array.isArray(items)) return map;

	for (const item of items as Array<Record<string, unknown>>) {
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
		if (Object.keys(art).length === 0 && !description && !developer) continue;
		map.set(cat, {
			...(Object.keys(art).length > 0 ? { art } : {}),
			...(description ? { description } : {}),
			...(developer ? { developer } : {}),
		});
	}
	return map;
};

/** What `catcache.bin` knows about one catalog item. */
export interface CatalogItem {
	readonly art?: Artwork;
	readonly description?: string;
	readonly developer?: string;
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

/**
 * Is the launcher here? A Manifests folder the sandbox may not open still means it is; only a
 * missing one means it is not. `denied` is logged, since the console cannot tell it from absent.
 */
export const detectLauncher = (cfg: {
	dataDir?: string;
}): Effect.Effect<boolean> =>
	Effect.gen(function* () {
		const manifests = path.join(dataDir(cfg), "Manifests");
		const access = dirAccess(manifests);
		if (access === "denied") {
			yield* Effect.logWarning(
				`the plugin runner can't open the Epic manifests folder ${manifests}`,
			);
		}
		return access !== "missing";
	});

export const plugin = defineLibraryPlugin({
	// One string: plugin id, provider id, store claim, and the id of the built-in scanner this
	// replaces — matching the package and repo names too.
	name: "epic",
	title: "Epic Games Launcher",
	configSchema: EpicConfig,

	detect: detectLauncher,

	scan: (cfg) =>
		Effect.sync(() => {
			const data = dataDir(cfg);
			// Parse the catalog cache ONCE for the whole scan, not per title.
			const items = catalogIndex(path.join(data, "Catalog", "catcache.bin"));
			const out: ProviderEntry[] = [];
			for (const name of listDir(path.join(data, "Manifests"))) {
				if (!name.endsWith(".item")) continue;
				// `.item` manifests are small JSON; the cap keeps a planted giant from OOMing us.
				const m = readJsonCapped<Manifest>(
					path.join(data, "Manifests", name),
					MAX_MANIFEST_BYTES,
				);
				if (!m) continue;
				const entry = entryFromManifest(m, items);
				if (entry) out.push(entry);
			}
			return out;
		}),

	launchers: launcherEntries,

	// Epic rewrites the manifest dir when a game is installed, removed or updated.
	watchDirs: (cfg) => {
		const manifests = path.join(dataDir(cfg), "Manifests");
		return isDir(manifests) ? [manifests] : [];
	},
});
