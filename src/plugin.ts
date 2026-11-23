// The itch.io library source: the games the itch app installed, in the host's library.
//
// Everything below `scan` is itch-specific: find butler's database, join caves to their games and
// install locations, and pick the executable butler's configurator found for this platform. The
// store claim, sync engine, `__config` surface, console registration and CLI verbs come from
// `defineLibraryPlugin`. The host never had a built-in itch scanner, so there is no parity baseline.
import * as os from "node:os";
import * as path from "node:path";
import {
	confinedJoin,
	defineLibraryPlugin,
	fileAccess,
	isDir,
	isFile,
	listDir,
	type ReadOnlyDb,
	withReadOnlyDb,
} from "@punktfunk/plugin-kit/library";
import type { ProviderEntry } from "@punktfunk/plugin-kit/wire";
import { Effect, Schema } from "effect";

const ItchConfig = Schema.Struct({
	/** Where `butler.db` lives, when it isn't in one of the standard places. */
	databasePath: Schema.optionalKey(
		Schema.String.annotate({
			title: "itch database",
			description:
				"Absolute path to butler.db. Leave empty to find it automatically.",
		}),
	),
	/** Publish a tile that opens the itch app itself (design D4). On by default, as every tile. */
	launcher: Schema.Boolean.annotate({
		title: "Show an itch tile",
		description: "Add a tile that opens the itch app itself.",
		default: true,
	}).pipe(
		Schema.withDecodingDefaultKey(Effect.succeed(true), {
			encodingStrategy: "omit",
		}),
	),
});

/** Which of butler's executable flavors the host can run directly. */
export type Platform = "linux" | "windows" | "macos";

const hostPlatform = (): Platform =>
	process.platform === "win32"
		? "windows"
		: process.platform === "darwin"
			? "macos"
			: "linux";

/**
 * Candidate `butler.db` locations. On Linux: the itch app's config dir and its Flatpak; on macOS,
 * its Application Support folder. On Windows the runner is LocalService, whose own %AppData% holds
 * nothing, so every profile under `%SystemDrive%\Users` is tried — the one the operator granted
 * read access to answers. The drive comes from the environment because Windows is not always
 * installed on C.
 */
const databaseCandidates = (): string[] => {
	if (process.platform === "win32") {
		const users = `${process.env.SystemDrive ?? "C:"}\\Users`;
		return listDir(users).map((name) =>
			path.join(users, name, "AppData\\Roaming\\itch\\db\\butler.db"),
		);
	}
	const out: string[] = [];
	const xdg = process.env.XDG_CONFIG_HOME;
	if (xdg) out.push(path.join(xdg, "itch/db/butler.db"));
	const home = os.homedir();
	if (home) {
		out.push(path.join(home, ".config/itch/db/butler.db"));
		out.push(path.join(home, ".var/app/io.itch.itch/config/itch/db/butler.db"));
		out.push(path.join(home, "Library/Application Support/itch/db/butler.db"));
	}
	return out;
};

const allCandidates = (cfg: { databasePath?: string }): string[] => [
	...(cfg.databasePath ? [cfg.databasePath] : []),
	...databaseCandidates(),
];

const findDatabase = (cfg: { databasePath?: string }): string | undefined =>
	allCandidates(cfg).find(isFile);

/**
 * A `butler.db` this process can see but not read. That is an itch install the operator can hand
 * us with one grant — not an absent one — and without the distinction both look like "not
 * installed", which is exactly how this trap hides.
 */
export const deniedDatabase = (cfg: {
	databasePath?: string;
}): string | undefined =>
	allCandidates(cfg).find((p) => fileAccess(p) === "denied");

/** Why the plugin is present but empty, once the host has been asked for the folder. */
export const accessHint = (db: string): string =>
	`itch is installed but ${db} is unreadable from the plugin runner — ` +
	"its access request is waiting in the console";

/** One entry of a butler verdict's `candidates` — only the fields the pick reads. */
interface Candidate {
	path?: string;
	flavor?: string;
	arch?: string;
}

/**
 * The candidate path butler's configurator found that this platform runs directly: the native
 * flavor (amd64 first), else a shell or batch script. On macOS an app bundle comes first, then a
 * bare binary, then a script. `html`, `jar` and `love` need the itch app's own runtime, so they
 * yield nothing and the cave is skipped.
 */
export const pickCandidate = (
	verdict: string | null | undefined,
	platform: Platform,
): string | undefined => {
	let parsed: { candidates?: unknown } | null;
	try {
		parsed = JSON.parse(verdict ?? "");
	} catch {
		return undefined;
	}
	const all = Array.isArray(parsed?.candidates)
		? (parsed.candidates as (Candidate | null)[])
		: [];
	if (platform === "macos") {
		const pick =
			all.find((c) => c?.flavor === "app-macos") ??
			all.find((c) => c?.flavor === "macos") ??
			all.find((c) => c?.flavor === "script");
		return pick?.path || undefined;
	}
	const native = platform === "linux" ? "linux" : "windows";
	const script = platform === "linux" ? "script" : "windows-script";
	const pick =
		all.find((c) => c?.flavor === native && c.arch === "amd64") ??
		all.find((c) => c?.flavor === native) ??
		all.find((c) => c?.flavor === script);
	return pick?.path || undefined;
};

/** One joined cave row. Columns a butler version lacks arrive as NULL. */
interface CaveRow {
	id: string;
	title: string | null;
	classification: string | null;
	cover_url: string | null;
	still_cover_url: string | null;
	verdict: string | null;
	install_folder_name: string | null;
	custom_install_folder: string | null;
	location: string | null;
	short_text: string | null;
	published_at: string | null;
	developer: string | null;
}

const columns = (h: ReadOnlyDb, table: string): Set<string> =>
	new Set(
		h.query<{ name: string }>(`PRAGMA table_info(${table})`).map((r) => r.name),
	);

/** The directory a cave resolves to, before checking whether its executable exists. */
const caveDir = (row: CaveRow): string | undefined =>
	row.custom_install_folder ||
	(row.location && row.install_folder_name
		? confinedJoin(row.location, row.install_folder_name)
		: undefined);

/** The joined rows the scan and the folder request both classify the same way. */
const caveRows = (h: ReadOnlyDb): CaveRow[] => {
	const caves = columns(h, "caves");
	const games = columns(h, "games");
	// A column this butler version lacks costs its field, never the whole source.
	const opt = (have: Set<string>, alias: string, name: string) =>
		have.has(name) ? `${alias}.${name} AS ${name}` : `NULL AS ${name}`;
	// The developer is the uploading account's display name; no `users` table, no developer.
	const byUser =
		games.has("user_id") && columns(h, "users").has("display_name");
	return h.query<CaveRow>(
		"SELECT c.id AS id, c.verdict AS verdict, " +
			"c.install_folder_name AS install_folder_name, " +
			`${opt(caves, "c", "custom_install_folder")}, g.title AS title, ` +
			`${opt(games, "g", "classification")}, ${opt(games, "g", "cover_url")}, ` +
			`${opt(games, "g", "still_cover_url")}, ${opt(games, "g", "short_text")}, ` +
			`${opt(games, "g", "published_at")}, ` +
			`${byUser ? "u.display_name" : "NULL"} AS developer, l.path AS location ` +
			"FROM caves c JOIN games g ON g.id = c.game_id " +
			"LEFT JOIN install_locations l ON l.id = c.install_location_id " +
			(byUser ? "LEFT JOIN users u ON u.id = g.user_id " : "") +
			"ORDER BY g.title COLLATE NOCASE",
	);
};

/** Only `https://` art is published: a client fetches it directly, so nothing else is loadable. */
const httpsArt = (v: string | null): string | undefined =>
	v?.startsWith("https://") ? v : undefined;

/**
 * The launchable caves in one `butler.db`, for the given platform. Exported with the platform as
 * a parameter so every branch runs under test on any OS.
 *
 * A cave is skipped when its game is not classified `game`, when no candidate suits the platform,
 * or when the executable is gone. The candidate path comes from the database and is confined to
 * the install dir: an escape refuses the cave rather than publishing a launch outside it. A macOS
 * app bundle is a folder, opened whole by the `app` template; its install dir is its detect signal.
 */
export const scanDb = (db: string, platform: Platform): ProviderEntry[] =>
	withReadOnlyDb(db, (h) => {
		const out: ProviderEntry[] = [];
		for (const row of caveRows(h)) {
			const title = row.title?.trim();
			if (!row.id || !title) continue;
			if ((row.classification ?? "game") !== "game") continue;
			const dir = caveDir(row);
			if (!dir) continue;
			const rel = pickCandidate(row.verdict, platform);
			if (!rel) continue;
			const exe = confinedJoin(dir, rel);
			const bundle = platform === "macos" && rel.endsWith(".app");
			if (!exe || !(bundle ? isDir(exe) : isFile(exe))) continue;
			const portrait = httpsArt(row.still_cover_url) ?? httpsArt(row.cover_url);
			// itch covers are landscape (≈630×500), so the same image is the header clients fall
			// back to and the hero behind a detail view.
			const wide = httpsArt(row.cover_url) ?? portrait;
			const year = Number(String(row.published_at ?? "").slice(0, 4));
			const description = row.short_text?.trim();
			const developer = row.developer?.trim();
			out.push({
				external_id: String(row.id),
				title,
				// The host runs the game itself, from our manifest's `game` template: it checks
				// both paths against the directories this plugin may reach before spawning.
				launch: bundle
					? { kind: "exec", value: "app", args: [{ name: "app", value: exe }] }
					: {
							kind: "exec",
							value: "game",
							args: [
								{ name: "exe", value: exe },
								{ name: "dir", value: dir },
							],
						},
				detect: bundle ? { install_dir: dir } : { install_dir: dir, exe },
				...(portrait
					? { art: { portrait, ...(wide ? { header: wide, hero: wide } : {}) } }
					: {}),
				platform: "PC",
				...(description ? { description } : {}),
				...(developer ? { developer } : {}),
				...(year > 1970 ? { release_year: year } : {}),
			});
		}
		return out;
	}) ?? [];

/**
 * The folders holding the install dirs this platform can launch from, whether or not they are
 * readable yet: one grant of an install location covers every game in it.
 */
export const wantedDbDirs = (db: string, platform: Platform): string[] =>
	withReadOnlyDb(db, (h) => [
		...new Set(
			caveRows(h).flatMap((row) => {
				if ((row.classification ?? "game") !== "game") return [];
				if (!pickCandidate(row.verdict, platform)) return [];
				const dir = caveDir(row);
				return dir ? [installRoot(dir)] : [];
			}),
		),
	]) ?? [];

/** An install dir's parent. The home folder and `/` are never granted, so those ask for the dir. */
export const installRoot = (dir: string): string => {
	const parent = path.dirname(dir);
	return parent === os.homedir() || parent === path.dirname(parent)
		? dir
		: parent;
};

/** Database directories and the install locations a readable database names. */
export const wantedDirs = (cfg: { databasePath?: string }): string[] => {
	const db = findDatabase(cfg);
	return [
		...new Set([
			...allCandidates(cfg).map(path.dirname),
			...(db ? wantedDbDirs(db, hostPlatform()) : []),
		]),
	];
};

/** The tile that opens the itch app itself (design D4), unless `launcher` is switched off. */
export const launcherEntries = (cfg: {
	launcher?: boolean;
}): ProviderEntry[] =>
	cfg.launcher !== false
		? [
				{
					// A `:` keeps it apart from every game id this source publishes.
					external_id: "launcher:itch",
					title: "itch",
					role: "launcher",
					icon: "itch",
					launch: { kind: "launcher_ui", value: "itch" },
					platform: "PC",
				},
			]
		: [];

export const plugin = defineLibraryPlugin({
	// One string: plugin id, provider id and store claim, matching the package and repo names.
	name: "itch",
	title: "itch.io",
	configSchema: ItchConfig,
	launchers: launcherEntries,

	// On Windows a readable database is the whole test: the itch app's own files sit in the same
	// unreadable profile, so nothing else can be checked. A database we can SEE but not read still
	// means itch is here — stay present so `scan` gets to say why, rather than reporting absent.
	detect: (cfg) =>
		Effect.sync(
			() =>
				findDatabase(cfg) !== undefined || deniedDatabase(cfg) !== undefined,
		),

	scan: (cfg) =>
		Effect.gen(function* () {
			const db = findDatabase(cfg);
			if (db) return scanDb(db, hostPlatform());
			const denied = deniedDatabase(cfg);
			if (denied) yield* Effect.logWarning(accessHint(denied));
			return [];
		}),

	wants: wantedDirs,

	// The itch app rewrites butler.db on every install and uninstall.
	watchDirs: (cfg) => {
		const db = findDatabase(cfg);
		return db ? [path.dirname(db)] : [];
	},
});
