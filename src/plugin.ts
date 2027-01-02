// The Xbox / Game Pass library source: your installed Xbox app titles, in the host's library.
//
// Everything below `scan` is Xbox-specific parsing. Everything else — claiming the `xbox` store so
// these entries keep the ids the host's own scanner gave them, the sync engine, the `__config`
// surface, the console registration, and the `detect` / `scan` / `parity` / `uninstall` CLI verbs —
// comes from `defineLibraryPlugin`.
//
// Ported from crates/punktfunk-host/src/library/xbox.rs, with ONE deliberate change, and it is the
// whole reason this plugin has a different launch kind from the scanner it replaces:
//
//   The host's scanner resolved each package's PackageFamilyName by enumerating
//   %ProgramData%\Microsoft\Windows\AppRepository\Packages. Measured on hardware 2026-08-06, that
//   directory is UnauthorizedAccessException for NT AUTHORITY\LocalService — the principal the
//   plugin runner runs as — while the host service (LocalSystem) reads all 348 entries.
//
// So this plugin does NOT resolve the PFN. It emits `<Identity>!<AppId>` under the `xbox` launch
// kind — both read straight out of MicrosoftGame.config, which IS readable de-privileged — and the
// host completes the AUMID at launch time. That keeps D1 (the plugin supplies a validated value,
// the host builds the command) and, unlike caching a PFN at install time, cannot go stale when a
// package update changes the publisher hash.
//
// Covers and metadata come from Microsoft's public store catalog by StoreId, cached on disk.
import * as path from "node:path";
import { makeCacheStore, pluginInfoLayer } from "@punktfunk/plugin-kit";
import {
	defineLibraryPlugin,
	dirAccess,
	fetchJson,
	fileAccess,
	isFile,
	listDir,
	MAX_MANIFEST_BYTES,
	readTextCapped,
	regQueryValue,
	regQueryValues,
} from "@punktfunk/plugin-kit/library";
import { AgeRating, type ProviderEntry } from "@punktfunk/plugin-kit/wire";
import { Effect, Schema } from "effect";
import { XMLParser } from "fast-xml-parser";

const XboxConfig = Schema.Struct({
	/**
	 * Extra `XboxGames` roots to scan, for an install folder that isn't a drive-root default.
	 * Annotated because the console's generic settings form derives its label and help from these.
	 */
	roots: Schema.Array(Schema.String)
		.annotate({
			title: "Extra game folders",
			description:
				"Absolute paths to additional XboxGames folders. Drive-root defaults are always scanned.",
		})
		.pipe(
			Schema.withDecodingDefaultKey(Effect.succeed([]), {
				encodingStrategy: "omit",
			}),
		),
	/**
	 * Publish a tile that opens the Xbox app itself (design D4). On by default; a host older than
	 * 0.38 refuses the whole sync over it, so the catalog's `minHost` must stay at 0.38+.
	 */
	launcher: Schema.Boolean.annotate({
		title: "Show an Xbox app tile",
		description: "Add a tile that opens the Xbox app itself.",
		default: true,
	}).pipe(
		Schema.withDecodingDefaultKey(Effect.succeed(true), {
			encodingStrategy: "omit",
		}),
	),
});

/**
 * Default GDK install roots: `<drive>:\XboxGames` on every fixed drive C–Z, exactly as the host's
 * scanner did. A custom folder (the undocumented `.GamingRoot`) is not covered — the `roots` config
 * field is the escape hatch. Pure-UWP titles live under the ACL-locked `WindowsApps` and come from
 * {@link scanPackages} instead.
 */
const defaultRoots = (): string[] => {
	const out: string[] = [];
	for (let c = "C".charCodeAt(0); c <= "Z".charCodeAt(0); c++) {
		out.push(`${String.fromCharCode(c)}:\\XboxGames`);
	}
	return out;
};

/** What one `MicrosoftGame.config` yields, before the entry is assembled. */
export interface GameConfig {
	readonly identity: string;
	/** Empty when the first `<Executable>` has no `Id`: the attribute is optional. */
	readonly appId: string;
	readonly title: string;
	readonly storeId: string;
	/** The first `<Executable>`'s `Name`, relative to `Content`; empty when absent. */
	readonly exe: string;
}

const parser = new XMLParser({
	ignoreAttributes: false,
	attributeNamePrefix: "@",
});

/**
 * Parse a `MicrosoftGame.config`.
 *
 * `identity` is `<Identity Name>`; `appId` and `exe` are the first `<Executable>`'s `Id` (the AUMID
 * app id, typically "Game") and `Name`. The title prefers `ShellVisuals@DefaultDisplayName`, but
 * that can be an unresolved `ms-resource:` reference — in which case it falls back to the install
 * folder name, then to the package name. All three fallbacks are carried over from the Rust
 * scanner, because the parity gate compares the resulting titles.
 */
export const parseGameConfig = (
	text: string,
	folder?: string,
): GameConfig | undefined => {
	let doc: Record<string, unknown>;
	try {
		doc = parser.parse(text) as Record<string, unknown>;
	} catch {
		return undefined;
	}
	const root = doc.Game as Record<string, unknown> | undefined;
	if (!root) return undefined;

	const identity = (root.Identity as Record<string, unknown> | undefined)?.[
		"@Name"
	];
	if (typeof identity !== "string" || !identity) return undefined;

	// `ExecutableList` holds one or many `Executable`; the XML parser collapses a single child to
	// an object rather than an array, so both shapes have to be accepted.
	const list = root.ExecutableList as Record<string, unknown> | undefined;
	const execs = list?.Executable;
	const first = (Array.isArray(execs) ? execs[0] : execs) as
		| Record<string, unknown>
		| undefined;
	const appId = typeof first?.["@Id"] === "string" ? first["@Id"] : "";
	const exe = typeof first?.["@Name"] === "string" ? first["@Name"] : "";

	const ddn = (root.ShellVisuals as Record<string, unknown> | undefined)?.[
		"@DefaultDisplayName"
	];
	const displayName =
		typeof ddn === "string" && ddn && !ddn.startsWith("ms-resource")
			? ddn
			: undefined;

	const storeIdRaw = root.StoreId;
	const storeId =
		typeof storeIdRaw === "string"
			? storeIdRaw
			: typeof storeIdRaw === "number"
				? String(storeIdRaw)
				: "";

	return {
		identity,
		appId,
		title: displayName ?? folder ?? identity,
		storeId,
		exe,
	};
};

/** The tile that opens the Xbox app itself (design D4), unless `launcher` is switched off. */
export const launcherEntries = (cfg: {
	launcher?: boolean;
}): ProviderEntry[] =>
	cfg.launcher !== false
		? [
				{
					// Store ids are upper-case, so this cannot collide with one.
					external_id: "launcher",
					title: "Xbox",
					role: "launcher",
					icon: "xbox",
					launch: { kind: "launcher_ui", value: "xbox" },
					platform: "PC",
				},
			]
		: [];

/** Every root to scan: the drive-root defaults plus whatever the operator added. */
const roots = (cfg: { roots?: readonly string[] }): string[] => [
	...defaultRoots(),
	...(cfg.roots ?? []),
];

/**
 * The app id Windows registered for a GDK title whose config names none, from the
 * `appxmanifest.xml` the packaging tools write beside it. Never guessed: Microsoft derives the
 * default from the executable's name, and a wrong id is a tile that opens nothing.
 */
const manifestAppId = (content: string): string => {
	const text = readTextCapped(
		path.join(content, "appxmanifest.xml"),
		MAX_MANIFEST_BYTES,
	);
	return (text && parseAppxManifest(text)?.appId) || "";
};

/**
 * Every GDK title under `all`, plus the config files we could SEE but not read (`blocked`) and
 * those with no app id to launch (`noAppId`). Split out of the plugin body so the walk is
 * testable against a temp tree — the kit wraps `scan`, so calling it directly is not possible.
 */
export const scanRoots = (
	all: readonly string[],
): { entries: ProviderEntry[]; blocked: string[]; noAppId: string[] } => {
	const entries: ProviderEntry[] = [];
	const seen = new Set<string>();
	const blocked: string[] = [];
	const noAppId: string[] = [];
	for (const root of all) {
		for (const folder of listDir(root)) {
			// The presence of Content\MicrosoftGame.config is the GAME marker — that is what
			// separates a GDK title from an ordinary UWP app.
			const content = path.join(root, folder, "Content");
			const cfgPath = path.join(content, "MicrosoftGame.config");
			// A folder with no config is simply not a game and stays silent; one we may not read
			// IS a game we are dropping, so it is collected and reported.
			const access = fileAccess(cfgPath);
			if (access === "denied") {
				blocked.push(cfgPath);
				continue;
			}
			if (access !== "ok") continue;
			// Capped like every other untrusted on-disk manifest: a planted multi-GB config must
			// not OOM us during enumeration (security-review 2026-07-17). A real one is a few KB.
			const text = readTextCapped(cfgPath, MAX_MANIFEST_BYTES);
			if (!text) continue;

			const g = parseGameConfig(text, folder);
			if (!g) continue;
			const appId = g.appId || manifestAppId(content);
			if (!appId) {
				noAppId.push(cfgPath);
				continue;
			}

			// The host keyed entries by StoreId when present, else the PFN. The PFN is exactly what
			// this plugin cannot resolve — so the Identity stands in for it. Both are stable per
			// package, so ids stay stable across syncs.
			const externalId = g.storeId || g.identity;
			if (seen.has(externalId)) continue;
			seen.add(externalId);

			// The Xbox app activates the package and exits, so the host never owns the game's
			// process: the exe is the sharper signal, the install dir the fallback.
			const install = path.join(root, folder);
			const exe = g.exe ? path.join(content, g.exe) : "";
			entries.push({
				external_id: externalId,
				title: g.title,
				// `<Identity>!<AppId>` — the host resolves the publisher hash and builds the AUMID
				// at launch (it can read AppRepository; this process cannot).
				launch: { kind: "xbox", value: `${g.identity}!${appId}` },
				detect:
					exe && isFile(exe)
						? { exe, install_dir: install }
						: { install_dir: install },
				platform: "PC",
			});
		}
	}
	return { entries, blocked, noAppId };
};

/** What one UWP `AppxManifest.xml` yields. `title` is empty for an `ms-resource:` name. */
export interface PackageManifest {
	readonly identity: string;
	readonly appId: string;
	readonly title: string;
	readonly exe: string;
}

/** Parse an `AppxManifest.xml`: the package identity and its first `<Application>`. */
export const parseAppxManifest = (
	text: string,
): PackageManifest | undefined => {
	let doc: Record<string, unknown>;
	try {
		doc = parser.parse(text) as Record<string, unknown>;
	} catch {
		return undefined;
	}
	const identity = at(doc, "Package", "Identity", "@Name");
	const apps = at(doc, "Package", "Applications", "Application");
	const first = Array.isArray(apps) ? apps[0] : apps;
	const appId = at(first, "@Id");
	// A package with no application is DLC or a content pack, not something to launch.
	if (typeof identity !== "string" || !identity) return undefined;
	if (typeof appId !== "string" || !appId) return undefined;
	const name = at(doc, "Package", "Properties", "DisplayName");
	const exe = at(first, "@Executable");
	return {
		identity,
		appId,
		title:
			typeof name === "string" && !name.startsWith("ms-resource") ? name : "",
		exe: typeof exe === "string" ? exe : "",
	};
};

/** One value per game package the Xbox app installed: `<PackageFullName>` = `{guid}#<PFN>`. */
const GAMING_PACKAGES =
	"HKLM\\SOFTWARE\\Microsoft\\GamingServices\\PackageRepository\\Package";
/** `<PackageFullName>\Path` is the install dir. `WindowsApps` itself cannot be listed. */
const APPMODEL_PACKAGES =
	"HKLM\\SOFTWARE\\Classes\\Local Settings\\Software\\Microsoft\\Windows\\CurrentVersion\\AppModel\\PackageRepository\\Packages";

/** The registry reads {@link scanPackages} makes, injectable so the walk runs off Windows. */
export interface PackageRegistry {
	readonly values: (key: string) => readonly { name: string; data: string }[];
	readonly value: (key: string, name: string) => string | undefined;
}

/**
 * Every title the Xbox app installed that the root walk did not find: the UWP-era ones, which
 * carry no `MicrosoftGame.config`. Keyed by Identity, since a manifest holds no StoreId. `pfn`
 * is for the catalog lookup only — the host still completes the AUMID itself.
 */
export const scanPackages = (
	found: ReadonlySet<string>,
	reg: PackageRegistry = { values: regQueryValues, value: regQueryValue },
): { entry: ProviderEntry; pfn: string }[] => {
	const out: { entry: ProviderEntry; pfn: string }[] = [];
	const seen = new Set(found);
	for (const { name: full, data } of reg.values(GAMING_PACKAGES)) {
		const pfn = data.split("#")[1] ?? "";
		const install = reg.value(`${APPMODEL_PACKAGES}\\${full}`, "Path");
		if (!install || !/^[\w.-]+_[a-z0-9]{13}$/.test(pfn)) continue;
		const text = readTextCapped(
			path.join(install, "AppxManifest.xml"),
			MAX_MANIFEST_BYTES,
		);
		const m = text ? parseAppxManifest(text) : undefined;
		if (!m || seen.has(m.identity)) continue;
		seen.add(m.identity);
		const exe = m.exe ? path.join(install, m.exe) : "";
		out.push({
			pfn,
			entry: {
				external_id: m.identity,
				// An unresolved name falls back to the Identity; the catalog title replaces it.
				title: m.title || m.identity,
				launch: { kind: "xbox", value: `${m.identity}!${m.appId}` },
				detect:
					exe && isFile(exe)
						? { exe, install_dir: install }
						: { install_dir: install },
				platform: "PC",
			},
		});
	}
	return out;
};

/** Art and metadata from the store catalog. A StoreId is stable, so it is cached per id. */
const Product = Schema.Struct({
	title: Schema.optionalKey(Schema.String),
	portrait: Schema.optionalKey(Schema.String),
	hero: Schema.optionalKey(Schema.String),
	header: Schema.optionalKey(Schema.String),
	logo: Schema.optionalKey(Schema.String),
	description: Schema.optionalKey(Schema.String),
	developer: Schema.optionalKey(Schema.String),
	publisher: Schema.optionalKey(Schema.String),
	release_year: Schema.optionalKey(Schema.Number),
	genres: Schema.optionalKey(Schema.Array(Schema.String)),
	/** By the host's names. A host that knows no ratings ignores them. */
	age_ratings: Schema.optionalKey(Schema.Array(Schema.String)),
});
export type Product = typeof Product.Type;

const at = (x: unknown, ...keys: (string | number)[]): unknown =>
	keys.reduce<unknown>(
		(o, k) =>
			o !== null && typeof o === "object"
				? (o as Record<string | number, unknown>)[k]
				: undefined,
		x,
	);
const str = (x: unknown): string | undefined =>
	typeof x === "string" && x.trim() !== "" ? x.trim() : undefined;

/**
 * A product's age ratings as the host names them. The catalog's `RatingId` is `PEGI:12`, with
 * `ESRB:E10` for E10+ and `USK:Everyone` for 0; `PEGI:!` advises parents and names no age.
 */
export const ratingsOf = (p: unknown): string[] => {
	const list = at(p, "MarketProperties", 0, "ContentRatings");
	return (Array.isArray(list) ? list : []).flatMap((r) => {
		const [board, rating] = (str(at(r, "RatingId")) ?? "").split(":");
		if (!rating || !["ESRB", "PEGI", "USK"].includes(board ?? "")) return [];
		if (rating === "!") return [];
		const name =
			rating === "E10" ? "E10+" : rating === "Everyone" ? "0" : rating;
		return [`${board} ${name}`];
	});
};

/**
 * One `displaycatalog` product → its StoreId and {@link Product}. Images are picked by
 * `ImagePurpose`; their `//host/…` URIs get an `https:` scheme, and anything else is dropped.
 */
export const productFromCatalog = (
	p: unknown,
): readonly [string, Product] | undefined => {
	const id = str(at(p, "ProductId"));
	if (!id) return undefined;
	const lp = at(p, "LocalizedProperties", 0);
	const images = new Map<string, string>();
	const list = at(lp, "Images");
	for (const img of Array.isArray(list) ? list : []) {
		const purpose = str(at(img, "ImagePurpose"));
		const uri = str(at(img, "Uri"));
		if (!purpose || !uri || images.has(purpose)) continue;
		const url = uri.startsWith("//") ? `https:${uri}` : uri;
		if (url.startsWith("https://")) images.set(purpose, url);
	}
	// A poster is 2:3; branded key art (584×800) is the closest stand-in.
	const portrait = images.get("Poster") ?? images.get("BrandedKeyArt");
	const hero = images.get("SuperHeroArt") ?? images.get("Hero");
	const header = images.get("TitledHeroArt");
	const logo = images.get("Logo");
	const title = str(at(lp, "ProductTitle"));
	const description = str(at(lp, "ShortDescription"));
	const developer = str(at(lp, "DeveloperName"));
	const publisher = str(at(lp, "PublisherName"));
	const year = Number(
		String(at(p, "MarketProperties", 0, "OriginalReleaseDate") ?? "").slice(
			0,
			4,
		),
	);
	const category = str(at(p, "Properties", "Category"));
	const ages = ratingsOf(p);
	return [
		id,
		{
			...(title ? { title } : {}),
			...(portrait ? { portrait } : {}),
			...(hero ? { hero } : {}),
			...(header ? { header } : {}),
			...(logo ? { logo } : {}),
			...(description ? { description } : {}),
			...(developer ? { developer } : {}),
			...(publisher ? { publisher } : {}),
			// A delisted title carries the catalog's 9998 sentinel.
			...(year > 1970 && year < 2100 ? { release_year: year } : {}),
			...(category ? { genres: [category] } : {}),
			...(ages.length > 0 ? { age_ratings: ages } : {}),
		},
	];
};

/** Whether a name is a rating the kit lists. The host drops any other name too. */
const isRating = Schema.is(AgeRating);

/** Lay a cached {@link Product} over an entry from the root walk. */
export const withProduct = (
	e: ProviderEntry,
	p: Product | undefined,
): ProviderEntry => {
	if (!p) return e;
	const { title, portrait, hero, header, logo, age_ratings, ...meta } = p;
	const ages = age_ratings?.filter(isRating) ?? [];
	// The catalog names a title only where the scan fell back to the package Identity.
	const unnamed = e.title === e.launch?.value.split("!")[0];
	const art = {
		...(portrait ? { portrait } : {}),
		...(hero ? { hero } : {}),
		...(header ? { header } : {}),
		...(logo ? { logo } : {}),
	};
	return {
		...e,
		...(unnamed && title ? { title } : {}),
		...(Object.keys(art).length > 0 ? { art } : {}),
		...meta,
		...(ages.length > 0 ? { age_ratings: ages } : {}),
	};
};

/** StoreIds whose lookup failed in this process: retried after a restart, not on every poll. */
const failed = new Set<string>();

/**
 * One catalog request for up to 20 StoreIds. An id the catalog does not return is cached as an
 * empty product, so a delisted title is not asked for again.
 */
const lookup = (ids: readonly string[]) =>
	fetchJson(
		`https://displaycatalog.mp.microsoft.com/v7.0/products?bigIds=${ids.join(",")}&market=US&languages=en-us`,
	).pipe(
		Effect.map((v) => {
			const products = at(v, "Products");
			const found = new Map(
				(Array.isArray(products) ? products : [])
					.map(productFromCatalog)
					.filter((x) => x !== undefined),
			);
			return ids.map((id) => [id, found.get(id) ?? {}] as const);
		}),
		Effect.catch(() =>
			Effect.sync(() => {
				for (const id of ids) failed.add(id);
				return [];
			}),
		),
	);

/** The catalog product for one package family — a UWP manifest holds no StoreId to batch by. */
const lookupFamily = (id: string, pfn: string) =>
	fetchJson(
		`https://displaycatalog.mp.microsoft.com/v7.0/products/lookup?alternateId=PackageFamilyName&Value=${encodeURIComponent(pfn)}&market=US&languages=en-us&fieldsTemplate=Details`,
	).pipe(
		Effect.map((v) => {
			const hit = productFromCatalog(at(v, "Products", 0));
			return [[id, hit?.[1] ?? {}] as const];
		}),
		Effect.catch(() =>
			Effect.sync(() => {
				failed.add(id);
				return [];
			}),
		),
	);

export const plugin = defineLibraryPlugin({
	// One string: plugin id, provider id, store claim, and the id of the built-in scanner this
	// replaces — matching the package and repo names too.
	name: "xbox",
	title: "Xbox / Game Pass",
	configSchema: XboxConfig,

	// A root or a `Content` this sandbox can see but not read still means a game is here: `wants`
	// asks for it, and reporting absent would hide the prompt behind "0 entries".
	detect: (cfg) =>
		Effect.sync(
			() =>
				roots(cfg).some(
					(r) =>
						dirAccess(r) === "denied" ||
						listDir(r).some(
							(d) =>
								fileAccess(
									path.join(r, d, "Content", "MicrosoftGame.config"),
								) !== "missing",
						),
				) || scanPackages(new Set()).length > 0,
		),

	scan: (cfg) =>
		Effect.gen(function* () {
			const { entries: gdk, blocked, noAppId } = scanRoots(roots(cfg));
			const identities = gdk.map((e) => e.launch?.value.split("!")[0] ?? "");
			const packages = scanPackages(new Set(identities));
			const entries = [...gdk, ...packages.map((p) => p.entry)];
			// Games we can see and cannot read. Silence here reads as "no Xbox games installed",
			// which is the one failure this account's de-privileging makes easy to hit.
			const first = blocked[0];
			if (first !== undefined) {
				yield* Effect.logWarning(
					`${blocked.length} Xbox title(s) skipped: the plugin cannot read their ` +
						`MicrosoftGame.config. First: ${first} — allow its Content folder ` +
						`when the console asks.`,
				);
			}

			if (noAppId[0] !== undefined) {
				yield* Effect.logWarning(
					`${noAppId.length} Xbox title(s) without an app id in MicrosoftGame.config ` +
						`or appxmanifest.xml. First: ${noAppId[0]}`,
				);
			}

			const cache = yield* makeCacheStore({
				schema: Schema.Record(Schema.String, Product),
				empty: {},
				// Versioned: a product cached before `age_ratings` existed would never be fetched again.
				fileName: "products-v2.json",
			}).pipe(Effect.provide(pluginInfoLayer({ name: "xbox" })));
			const known = yield* cache.get;
			// Entries keyed by the Identity fallback have no StoreId to look up.
			const missing = entries
				.map((e) => e.external_id)
				.filter(
					(id) =>
						/^[0-9A-Z]{12}$/.test(id) && !(id in known) && !failed.has(id),
				);
			const batches: string[][] = [];
			for (let i = 0; i < missing.length; i += 20) {
				batches.push(missing.slice(i, i + 20));
			}
			const families = packages.filter(
				(p) =>
					!(p.entry.external_id in known) && !failed.has(p.entry.external_id),
			);
			const fetched = [
				...(yield* Effect.forEach(batches, lookup)).flat(),
				...(yield* Effect.forEach(families, (p) =>
					lookupFamily(p.entry.external_id, p.pfn),
				)).flat(),
			];
			const found = Object.fromEntries(fetched);
			if (fetched.length > 0) {
				yield* cache.update((c) => ({ ...c, ...found })).pipe(Effect.ignore);
			}
			const all = { ...known, ...found };
			return entries.map((e) => withProduct(e, all[e.external_id]));
		}),

	launchers: launcherEntries,

	// Each game's `Content` holds the one file read. A shut root is asked for as `*\Content`,
	// one yes per drive, beside its own listing; a locked `Content` under a readable root by
	// itself. A host that does not know patterns refuses the first and takes the rest.
	wants: (cfg) => [
		...roots(cfg)
			.filter((r) => dirAccess(r) === "denied")
			.flatMap((r) => [
				{ path: path.join(r, "*", "Content"), files: true },
				{ path: r, files: true },
			]),
		...scanRoots(roots(cfg)).blocked.map((c) => ({
			path: path.win32.dirname(c),
			files: true,
		})),
	],

	// Installing or removing a title rewrites its root.
	watchDirs: (cfg) => roots(cfg).filter((r) => listDir(r).length > 0),
});
