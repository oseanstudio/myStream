// The GOG library source: your installed GOG games, in the host's library.
//
// Everything below `scan` is GOG-specific parsing. Everything else — claiming the `gog` store so
// these entries keep the ids the host's own scanner gave them, the sync engine, the `__config`
// surface the console renders settings from, the console registration, and the `detect` / `scan` /
// `parity` / `uninstall` CLI verbs — comes from `defineLibraryPlugin`.
//
// Ported from the host's in-tree scanner (crates/punktfunk-host/src/library/gog.rs). GOG launches
// the game's exe DIRECTLY — Galaxy is never involved — so the launch value stays the host's
// tab-separated `<exe>\t<args>\t<workdir>` spawn triple under the `gog` kind, and the host still
// owns turning that into a process (D1).
//
// Runs under the plugin runner's principal, which on Windows is NT AUTHORITY\LocalService. Verified
// on hardware 2026-08-06: HKLM is readable there (`HKLM\...\Valve\Steam` answered), so the registry
// walk below works de-privileged. `HKCU` and user profiles are NOT readable, which is why nothing
// here reaches for either. Galaxy writes each game's play task beside its path, so a scan reads
// nothing from a game's folder unless a record lacks it. Covers and metadata come from GOG's
// public product API, cached on disk.
import * as path from "node:path";
import { makeCacheStore, pluginInfoLayer } from "@punktfunk/plugin-kit";
import {
	confinedJoin,
	defineLibraryPlugin,
	dirAccess,
	fetchJson,
	isDir,
	readJsonCapped,
	regQueryValue,
	regSubKeys,
} from "@punktfunk/plugin-kit/library";
import { AgeRating, type ProviderEntry } from "@punktfunk/plugin-kit/wire";
import { Effect, Schema } from "effect";

/**
 * 32-bit GOG writes under `WOW6432Node`; a 64-bit reader takes the explicit path. This is the same
 * key the host's scanner read, so the product ids — and therefore the entry ids — are identical.
 */
const GAMES_KEY = "HKLM\\SOFTWARE\\WOW6432Node\\GOG.com\\Games";

const GogConfig = Schema.Struct({
	/**
	 * Publish a tile that opens GOG Galaxy itself (design D4). On by default; a host older than
	 * 0.38 refuses the whole sync over it, so the catalog's `minHost` must stay at 0.38+.
	 */
	launcher: Schema.Boolean.annotate({
		title: "Show a GOG Galaxy tile",
		description: "Add a tile that opens GOG Galaxy itself.",
		default: true,
	}).pipe(
		Schema.withDecodingDefaultKey(Effect.succeed(true), {
			encodingStrategy: "omit",
		}),
	),
});

/** One `playTasks` entry from a `goggame-<id>.info` manifest. */
interface PlayTask {
	readonly type?: string;
	readonly isPrimary?: boolean;
	readonly path?: string;
	readonly arguments?: string;
	readonly workingDir?: string;
}

/**
 * The primary play task from `<install>\goggame-<id>.info`, as the host's spawn triple
 * `(absolute exe, args, working dir)`. Prefers `isPrimary` + `FileTask`, else the first `FileTask`.
 *
 * Paths are resolved against `install` and **confined to it**. A crafted manifest could otherwise
 * point the exe (or the working dir) at an arbitrary program: on Windows a drive prefix, a root, or
 * a `..` component all let a join REPLACE or climb out of the base. That guard is the reason this
 * function refuses rather than falls back — it is carried over verbatim from the Rust scanner
 * (security-review 2026-07-17), and `confinedJoin` is the kit's implementation of the same rule.
 */
export const playTask = (
	install: string,
	id: string,
): { exe: string; args: string; workdir: string } | undefined => {
	const manifest = confinedJoin(install, `goggame-${id}.info`);
	if (!manifest) return undefined;
	const v = readJsonCapped<{ playTasks?: PlayTask[] }>(manifest);
	const tasks = v?.playTasks;
	if (!Array.isArray(tasks)) return undefined;

	const isFileTask = (t: PlayTask) => t.type === "FileTask";
	const pick =
		tasks.find((t) => t.isPrimary === true && isFileTask(t)) ??
		tasks.find(isFileTask);
	if (!pick?.path) return undefined;

	// The exe escaping the install dir refuses the whole entry — never a partial launch.
	const exe = confinedJoin(install, pick.path);
	if (!exe) return undefined;

	// A working dir that escapes falls back to the install root (safe) rather than failing: it is
	// not the thing being executed, so refusing the title over it would cost more than it buys.
	const workdir = pick.workingDir
		? (confinedJoin(install, pick.workingDir) ?? install)
		: install;

	return { exe, args: pick.arguments ?? "", workdir };
};

/** `abs` when it lies under `install`, drive and case as Windows compares them; else `undefined`. */
export const confinedAbs = (
	install: string,
	abs: string,
): string | undefined => {
	const rel = path.win32.relative(install, abs);
	return rel !== "" && !rel.startsWith("..") && !path.win32.isAbsolute(rel)
		? abs
		: undefined;
};

/** The task values Galaxy writes beside `PATH` in a game's registry key. */
export interface RegistryTask {
	readonly exe?: string;
	readonly launchParam?: string;
	readonly workingDir?: string;
}

/**
 * The play task from a game's registry key, as the host's spawn triple, so a scan needs nothing
 * from the game's folder. Confined like the manifest's task: an `EXE` outside the install dir, or
 * none, yields nothing and the manifest is read instead; a working dir outside it falls back to
 * the install dir.
 */
export const registryTask = (
	install: string,
	values: RegistryTask,
): { exe: string; args: string; workdir: string } | undefined => {
	const exe = values.exe ? confinedAbs(install, values.exe) : undefined;
	if (!exe) return undefined;
	const workdir = values.workingDir
		? (confinedAbs(install, values.workingDir) ?? install)
		: install;
	return { exe, args: values.launchParam ?? "", workdir };
};

/** Art and metadata from GOG's product API. Product ids are stable, so it is cached per id. */
const Product = Schema.Struct({
	portrait: Schema.optionalKey(Schema.String),
	hero: Schema.optionalKey(Schema.String),
	logo: Schema.optionalKey(Schema.String),
	developer: Schema.optionalKey(Schema.String),
	publisher: Schema.optionalKey(Schema.String),
	release_year: Schema.optionalKey(Schema.Number),
	genres: Schema.optionalKey(Schema.Array(Schema.String)),
	/** By the host's names. A host that knows no ratings ignores them. */
	age_ratings: Schema.optionalKey(Schema.Array(Schema.String)),
});
export type Product = typeof Product.Type;

const at = (x: unknown, ...keys: string[]): unknown =>
	keys.reduce<unknown>(
		(o, k) =>
			o !== null && typeof o === "object"
				? (o as Record<string, unknown>)[k]
				: undefined,
		x,
	);
const str = (x: unknown): string | undefined =>
	typeof x === "string" && x !== "" ? x : undefined;
const names = (x: unknown): string[] =>
	Array.isArray(x)
		? x.map((e) => str(at(e, "name"))).filter((n) => n !== undefined)
		: [];

/** The ESRB rating by the age GOG gives with it. */
const ESRB: Readonly<Record<number, string>> = {
	6: "E",
	10: "E10+",
	13: "T",
	17: "M",
	18: "AO",
};

/** A product's age ratings as the host names them: `PEGI 12`, `ESRB T`, `USK 6`. */
export const ratingsOf = (v: unknown): string[] => {
	const age = (board: string) => {
		const n = at(v, "_embedded", `${board}Rating`, "ageRating");
		return typeof n === "number" ? n : undefined;
	};
	const [esrb, pegi, usk] = [age("esrb"), age("pegi"), age("usk")];
	const letter = esrb === undefined ? undefined : ESRB[esrb];
	return [
		...(letter ? [`ESRB ${letter}`] : []),
		...(pegi === undefined ? [] : [`PEGI ${pegi}`]),
		...(usk === undefined ? [] : [`USK ${usk}`]),
	];
};

/**
 * `api.gog.com/v2/games/<id>` → {@link Product}. No auth. `boxArtImage` is the 342×482 cover
 * Galaxy shows; tags ("Role-playing", "Fantasy") stand in for genres. Only https art is kept.
 */
export const productFromV2 = (v: unknown): Product => {
	const href = (k: string) => {
		const h = str(at(v, "_links", k, "href"));
		return h?.startsWith("https://") ? h : undefined;
	};
	const portrait = href("boxArtImage");
	const hero = href("galaxyBackgroundImage") ?? href("backgroundImage");
	const logo = href("logo");
	const developer = names(at(v, "_embedded", "developers")).join(", ");
	const publisher = str(at(v, "_embedded", "publisher", "name"));
	const year = Number(
		String(at(v, "_embedded", "product", "globalReleaseDate") ?? "").slice(
			0,
			4,
		),
	);
	const genres = names(at(v, "_embedded", "tags")).slice(0, 4);
	const ages = ratingsOf(v);
	return {
		...(portrait ? { portrait } : {}),
		...(hero ? { hero } : {}),
		...(logo ? { logo } : {}),
		...(developer ? { developer } : {}),
		...(publisher ? { publisher } : {}),
		...(year > 1970 ? { release_year: year } : {}),
		...(genres.length > 0 ? { genres } : {}),
		...(ages.length > 0 ? { age_ratings: ages } : {}),
	};
};

/** Whether a name is a rating the kit lists. The host drops any other name too. */
const isRating = Schema.is(AgeRating);

/** Lay a cached {@link Product} over an entry from the registry walk. */
export const withProduct = (
	e: ProviderEntry,
	p: Product | undefined,
): ProviderEntry => {
	if (!p) return e;
	const { portrait, hero, logo, age_ratings, ...meta } = p;
	const ages = age_ratings?.filter(isRating) ?? [];
	const art = {
		...(portrait ? { portrait } : {}),
		...(hero ? { hero } : {}),
		...(logo ? { logo } : {}),
	};
	return {
		...e,
		...(Object.keys(art).length > 0 ? { art } : {}),
		...meta,
		...(ages.length > 0 ? { age_ratings: ages } : {}),
	};
};

/** Ids whose lookup failed in this process: retried after a restart, not on every poll. */
const failed = new Set<string>();

const lookup = (id: string) =>
	fetchJson(`https://api.gog.com/v2/games/${id}?locale=en-US`).pipe(
		Effect.map((v) => [id, productFromV2(v)] as const),
		Effect.catch(() =>
			Effect.sync(() => {
				failed.add(id);
				return undefined;
			}),
		),
	);

/** Installed games from the registry, before any art or metadata. */
const scanRegistry = (): ProviderEntry[] => {
	const out: ProviderEntry[] = [];
	// The subkey name IS the GOG product id — and therefore the external_id, so the host
	// composes `gog:<id>` byte-identically to the built-in scanner.
	for (const id of regSubKeys(GAMES_KEY)) {
		const key = `${GAMES_KEY}\\${id}`;
		const install = regQueryValue(key, "PATH");
		// A folder this sandbox may not read still exists: the host runs the game itself.
		if (!install || dirAccess(install) === "missing") continue;

		// Galaxy's own record first; a record without a task falls back to the manifest in the
		// game's folder, which `wants` asks for when it is shut.
		const task =
			registryTask(install, {
				exe: regQueryValue(key, "EXE"),
				launchParam: regQueryValue(key, "LAUNCHPARAM"),
				workingDir: regQueryValue(key, "WORKINGDIR"),
			}) ?? playTask(install, id);
		// No resolvable play task = nothing to launch. The built-in scanner skipped these
		// too, so the parity gate depends on skipping them here.
		if (!task) continue;

		out.push({
			external_id: id,
			title: regQueryValue(key, "GAMENAME") ?? id,
			launch: {
				kind: "gog",
				value: `${task.exe}\t${task.args}\t${task.workdir}`,
			},
			// GOG runs the game's own exe, so the host owns the process and both detect
			// signals are exact — no launcher hands off here.
			detect: { exe: task.exe, install_dir: install },
			platform: "PC",
		});
	}
	return out;
};

/** The tile that opens GOG Galaxy itself (design D4), unless `launcher` is switched off. */
export const launcherEntries = (cfg: {
	launcher?: boolean;
}): ProviderEntry[] =>
	cfg.launcher !== false
		? [
				{
					// Game ids are digits, so this cannot collide with one.
					external_id: "launcher",
					title: "GOG Galaxy",
					role: "launcher",
					icon: "gog",
					launch: { kind: "launcher_ui", value: "gog" },
					platform: "PC",
				},
			]
		: [];

export const plugin = defineLibraryPlugin({
	// One string: plugin id, provider id, store claim, and the id of the built-in scanner this
	// replaces — matching the package and repo names too. That identity chain is what keeps entry
	// ids, GameStream app ids and the operator's enable/disable state intact across the migration.
	name: "gog",
	title: "GOG Galaxy",
	configSchema: GogConfig,

	detect: (_cfg) => Effect.sync(() => regSubKeys(GAMES_KEY).length > 0),

	scan: (_cfg) =>
		Effect.gen(function* () {
			const games = scanRegistry();
			const cache = yield* makeCacheStore({
				schema: Schema.Record(Schema.String, Product),
				empty: {},
				// Versioned: a product cached before `age_ratings` existed would never be fetched again.
				fileName: "products-v2.json",
			}).pipe(Effect.provide(pluginInfoLayer({ name: "gog" })));
			const known = yield* cache.get;
			const missing = games
				.map((g) => g.external_id)
				.filter((id) => /^\d+$/.test(id) && !(id in known) && !failed.has(id));
			const fetched = yield* Effect.forEach(missing, lookup, {
				concurrency: 4,
			});
			const found = Object.fromEntries(fetched.filter((x) => x !== undefined));
			if (Object.keys(found).length > 0) {
				yield* cache.update((c) => ({ ...c, ...found })).pipe(Effect.ignore);
			}
			const all = { ...known, ...found };
			return games.map((g) => withProduct(g, all[g.external_id]));
		}),

	launchers: launcherEntries,

	// A game whose record lacks its task needs the manifest at its folder's root: that folder is
	// asked for by its own files, and only while it is shut.
	wants: (_cfg) =>
		installs()
			.filter((game) => !game.task && dirAccess(game.path) === "denied")
			.map((game) => ({ path: game.path, files: true })),

	// A game is installed or removed by Galaxy writing the registry, which no filesystem watch can
	// see; the kit's poll is the only trigger. Watch the install roots we know about so a manifest
	// rewrite (an update changing the play task) still lands promptly.
	watchDirs: (_cfg) =>
		installs()
			.map((game) => game.path)
			.filter(isDir),
});

/** Every install Galaxy's registry names, and whether its record carries the play task. */
function installs(): { path: string; task: boolean }[] {
	return regSubKeys(GAMES_KEY).flatMap((id) => {
		const key = `${GAMES_KEY}\\${id}`;
		const install = regQueryValue(key, "PATH");
		return install
			? [{ path: install, task: regQueryValue(key, "EXE") !== undefined }]
			: [];
	});
}
