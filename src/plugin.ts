// The Amazon Games library source: your installed Amazon Games titles, in the host's library.
// Everything below `scan` is Amazon-specific; the store claim, sync engine, `__config` surface,
// console registration and CLI verbs come from `defineLibraryPlugin`. Windows only — Heroic
// covers Amazon on Linux.
import * as path from "node:path";
import {
	confinedJoin,
	defineLibraryPlugin,
	dirAccess,
	fileAccess,
	isFile,
	listDir,
	readJsonCapped,
	withReadOnlyDb,
} from "@punktfunk/plugin-kit/library";
import { AgeRating, type ProviderEntry } from "@punktfunk/plugin-kit/wire";
import { Effect, Schema } from "effect";
import { ratingName } from "./ratings.js";

const WINDOWS = process.platform === "win32";

const AmazonConfig = Schema.Struct({
	/**
	 * Where `GameInstallInfo.sqlite` lives, when discovery cannot find it. Annotated because the
	 * console's generic settings form derives its label and help text from exactly these.
	 */
	databasePath: Schema.optionalKey(
		Schema.String.annotate({
			title: "Amazon Games database",
			description:
				"Absolute path to GameInstallInfo.sqlite. Leave empty to find it automatically.",
		}),
	),
	/** Publish a tile that opens Amazon Games itself (design D4). On by default, as every tile. */
	launcher: Schema.Boolean.annotate({
		title: "Show an Amazon Games tile",
		description: "Add a tile that opens Amazon Games itself.",
		default: true,
	}).pipe(
		Schema.withDecodingDefaultKey(Effect.succeed(true), {
			encodingStrategy: "omit",
		}),
	),
});

/** The install database, relative to a profile's `%LocalAppData%` — the path Playnite reads. */
const DB_UNDER_LOCALAPPDATA = path.join(
	"Amazon Games",
	"Data",
	"Games",
	"Sql",
	"GameInstallInfo.sqlite",
);
/** The app's default library root: present means Amazon Games is installed, db readable or not. */
const LIBRARY_ROOT = "C:\\Amazon Games\\Library";
/** `%SystemDrive%`, not a literal `C:` — Windows is not always installed on C. */
const USERS_ROOT = `${process.env.SystemDrive ?? "C:"}\\Users`;
/** Profile folders that never hold a real user's Amazon Games data. */
const NOT_A_USER = new Set(["public", "default", "default user", "all users"]);

/**
 * What the operator does once, naming the database we actually found. A plugin cannot read
 * another account's profile until its folder is allowed; only the `Sql` folder needs it.
 */
export const grantHint = (db: string): string =>
	`Amazon Games is installed but ${db} is not readable yet. Allow its folder when the ` +
	"console asks, or run this from an elevated prompt: " +
	`punktfunk-host plugins grant amazon "${path.win32.dirname(db)}"`;

/** Nothing to grant — the scan found no database at all, on any profile. */
const NO_DATABASE =
	"No Amazon Games database found. If Amazon Games is installed, point `databasePath` at its " +
	"GameInstallInfo.sqlite.";

/** The database path every profile under `usersRoot` would have, readable or not. */
export const profileDatabases = (usersRoot: string): string[] =>
	listDir(usersRoot)
		.filter((name) => !NOT_A_USER.has(name.toLowerCase()))
		.map((name) =>
			path.join(usersRoot, name, "AppData", "Local", DB_UNDER_LOCALAPPDATA),
		);

/** Config path, then the runner's own profile, then every profile on the box. */
const databaseCandidates = (cfg: { databasePath?: string }): string[] => {
	const local = process.env.LOCALAPPDATA;
	return [
		...(cfg.databasePath ? [cfg.databasePath] : []),
		...(local ? [path.join(local, DB_UNDER_LOCALAPPDATA)] : []),
		...profileDatabases(USERS_ROOT),
	];
};

const findDatabase = (cfg: { databasePath?: string }): string | undefined =>
	databaseCandidates(cfg).find(isFile);

/**
 * A database this process can see but not read — the case an operator can fix, as opposed to
 * Amazon Games simply not being installed. Only consulted once a scan has already come up empty,
 * so the extra stats cost nothing on the happy path.
 */
export const deniedDatabase = (cfg: {
	databasePath?: string;
}): string | undefined =>
	databaseCandidates(cfg).find((p) => fileAccess(p) === "denied");

/**
 * The game's own exe from `<install>\fuel.json` — `Main.Command`, relative to the install dir,
 * the shape Playnite and nile both read. Confined to the install dir: the file is user-writable,
 * and an escaping path would name an arbitrary program as the process the host watches.
 * `undefined` when absent, malformed or escaping.
 */
export const fuelExe = (install: string): string | undefined => {
	const fuel = readJsonCapped<{ Main?: { Command?: unknown } }>(
		path.join(install, "fuel.json"),
	);
	const command = fuel?.Main?.Command;
	return typeof command === "string"
		? confinedJoin(install, command)
		: undefined;
};

interface Row {
	Id: unknown;
	ProductTitle: unknown;
	InstallDirectory?: unknown;
}

/** Whether a name is a rating the kit lists. The host drops any other name too. */
const isRating = Schema.is(AgeRating);

/** The app's own catalog of the account's games, beside the install database. */
const PRODUCTS = "GameProductInfo.sqlite";

/**
 * Age ratings by product id from `GameProductInfo.sqlite`, as the host names them. Empty when the
 * file is missing or an app version has other columns.
 */
export const productRatings = (file: string): Map<string, string[]> => {
	const rows =
		withReadOnlyDb(file, (db) =>
			db.query<{ id: unknown; esrb: unknown; pegi: unknown; usk: unknown }>(
				"SELECT ProductIdStr AS id, EsrbRating AS esrb, PegiRating AS pegi, " +
					"UskRating AS usk FROM DbSet",
			),
		) ?? [];
	return new Map(
		rows.map((r) => [
			String(r.id),
			[
				ratingName("ESRB", r.esrb),
				ratingName("PEGI", r.pegi),
				ratingName("USK", r.usk),
			].filter((n) => n !== undefined),
		]),
	);
};

/** The host interpolates the id into `amazon-games://play/<id>` and refuses anything else. */
const VALID_ID = /^[A-Za-z0-9._-]{1,128}$/;

/**
 * Every installed title in a `GameInstallInfo.sqlite`, or `undefined` when the file cannot be
 * opened — the LocalService-without-a-grant case, which the caller reports and a plain `[]`
 * would hide. Columns are checked before they are selected, so a launcher upgrade that drops one
 * costs that field, not the library: no `Installed` lists every row, no `InstallDirectory` lists
 * titles without a detect hint.
 */
export const scanDatabase = (file: string): ProviderEntry[] | undefined =>
	withReadOnlyDb(file, (db) => {
		const have = new Set(
			db.query<{ name: string }>("PRAGMA table_info(DbSet)").map((c) => c.name),
		);
		if (!have.has("Id") || !have.has("ProductTitle")) return [];
		const dirCol = have.has("InstallDirectory");
		const rows = db.query<Row>(
			`SELECT Id, ProductTitle${dirCol ? ", InstallDirectory" : ""} FROM DbSet` +
				(have.has("Installed") ? " WHERE Installed = 1" : "") +
				" ORDER BY ProductTitle COLLATE NOCASE",
		);
		const ratings = productRatings(path.join(path.dirname(file), PRODUCTS));
		const out: ProviderEntry[] = [];
		for (const row of rows) {
			const id = typeof row.Id === "string" ? row.Id : "";
			const title =
				typeof row.ProductTitle === "string" ? row.ProductTitle.trim() : "";
			if (!VALID_ID.test(id) || title === "") continue;
			const dir =
				typeof row.InstallDirectory === "string" ? row.InstallDirectory : "";
			// A folder that is gone means the title was removed outside the app; its tile would
			// only fail to start. Playnite skips these too. One this sandbox may not read stays.
			if (dirCol && dirAccess(dir) === "missing") continue;
			const exe = dirCol ? fuelExe(dir) : undefined;
			const ages = (ratings.get(id) ?? []).filter(isRating);
			out.push({
				external_id: id,
				title,
				launch: { kind: "amazon", value: id },
				...(dirCol
					? { detect: { install_dir: dir, ...(exe ? { exe } : {}) } }
					: {}),
				platform: "PC",
				// A host that knows no ratings ignores them.
				...(ages.length > 0 ? { age_ratings: ages } : {}),
			});
		}
		return out;
	});

/** The tile that opens Amazon Games itself (design D4), unless `launcher` is switched off. */
export const launcherEntries = (cfg: {
	launcher?: boolean;
}): ProviderEntry[] =>
	cfg.launcher !== false
		? [
				{
					// A `:` keeps it apart from every game id this source publishes.
					external_id: "launcher:amazon",
					title: "Amazon Games",
					role: "launcher",
					icon: "amazon",
					launch: { kind: "launcher_ui", value: "amazon" },
					platform: "PC",
				},
			]
		: [];

export const plugin = defineLibraryPlugin({
	// One string: plugin id, provider id and store claim, matching the package and repo names.
	name: "amazon",
	title: "Amazon Games",
	configSchema: AmazonConfig,
	launchers: launcherEntries,

	// The database is the real signal; the default library root, readable or not, keeps
	// "present" true while the database exists but this sandbox cannot read it yet, so `scan`
	// gets to say why and `wants` gets to ask.
	detect: (cfg) =>
		Effect.sync(
			() =>
				WINDOWS &&
				(findDatabase(cfg) !== undefined ||
					dirAccess(LIBRARY_ROOT) !== "missing"),
		),

	scan: (cfg) =>
		Effect.gen(function* () {
			if (!WINDOWS) return [];
			const db = findDatabase(cfg);
			const entries = db ? scanDatabase(db) : undefined;
			if (entries) return entries;
			// Say which of the two it is: a grant the operator can make, or nothing installed.
			const denied = deniedDatabase(cfg);
			yield* Effect.logWarning(denied ? grantHint(denied) : NO_DATABASE);
			return [];
		}),

	// A database found but not readable: its folder goes before the operator, by its own files.
	wants: (cfg) =>
		databaseCandidates(cfg)
			.filter((p) => fileAccess(p) === "denied")
			.map((p) => ({ path: path.dirname(p), files: true })),

	// No art: the database carries none, and the store's CDN needs an entitlement token.
	// Installing or removing a game rewrites the database, so its folder is the one to watch.
	watchDirs: (cfg) => {
		const db = findDatabase(cfg);
		return db ? [path.dirname(db)] : [];
	},
});
