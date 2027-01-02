// Hydra's library as the host sees it: where Hydra keeps its data, what its records say, and
// the entry and download row each one becomes. Hydra 4 and 5 write the same records: 4's are in
// `src/main/level` in hydralauncher/hydra, 5's in `crates/hydra-db` and `crates/hydra-core`.
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import type { DownloadRow } from "@punktfunk/plugin-kit";
import {
	type ArtKind,
	dirAccess,
	fileUrl,
	listDir,
	steamCdnUrl,
} from "@punktfunk/plugin-kit/library";
import { AgeRating, type ProviderEntry } from "@punktfunk/plugin-kit/wire";
import { Schema } from "effect";
import { readLevelDb } from "./leveldb.js";

export interface HydraGame {
	readonly title?: string;
	readonly objectId?: string;
	readonly shop?: string;
	readonly isDeleted?: boolean;
	/** The player hid the title in Hydra; Hydra 4 calls it `isHidden`. */
	readonly isConcealed?: boolean;
	readonly isHidden?: boolean;
	/** The store record Hydra matched the title to, when that isn't its own. */
	readonly catalogueGame?: {
		readonly shop?: string;
		readonly objectId?: string;
	} | null;
	readonly executablePath?: string | null;
	readonly coverImageUrl?: string | null;
	readonly libraryImageUrl?: string | null;
	readonly libraryHeroImageUrl?: string | null;
	readonly logoImageUrl?: string | null;
	readonly customCoverImageUrl?: string | null;
	readonly customHeroImageUrl?: string | null;
	readonly customLogoImageUrl?: string | null;
	readonly platform?: string | null;
	readonly discs?: ReadonlyArray<{ readonly path?: string }>;
	readonly selectedDiscPath?: string | null;
}

export interface HydraDownload {
	readonly downloadPath?: string;
	readonly folderName?: string | null;
	readonly bytesDownloaded?: number;
	readonly fileSize?: number | null;
	readonly status?: string | null;
	readonly queued?: boolean;
	readonly extracting?: boolean;
	readonly extractionProgress?: number;
}

export interface HydraAssets {
	readonly coverImageUrl?: string | null;
	/** Wide, unlike the cover. */
	readonly libraryImageUrl?: string | null;
	readonly libraryHeroImageUrl?: string | null;
	readonly logoImageUrl?: string | null;
}

/** The pictures the player picked for a title in Hydra 5. */
export interface HydraArtwork {
	readonly selected?: Partial<
		Record<"grid" | "hero" | "logo", { readonly url?: string | null }>
	>;
}

/** A record and the sequence of its last write. */
export interface Seen<T> {
	readonly seq: number;
	readonly record: T;
}

export interface HydraLibrary {
	readonly games: Map<string, HydraGame>;
	readonly downloads: Map<string, Seen<HydraDownload>>;
	readonly assets: Map<string, HydraAssets>;
	readonly artwork: Map<string, HydraArtwork>;
	/** What the store page Hydra last showed of a game says about it. */
	readonly pages: Map<string, PageMeta>;
}

/** `[A-Za-z0-9._-]`, the host's `id` parameter class for the run link's values. */
const ID = /^[A-Za-z0-9._-]{1,128}$/;
const NOT_A_USER = new Set(["public", "default", "default user", "all users"]);

/** Hydra 5's data folder, then Hydra 4's. */
const FOLDERS = ["hydralauncher-native", "hydralauncher"] as const;

/** Hydra's data folders: the configured one, then Linux's, then every Windows profile's. */
export const dataDirs = (cfg: { dataDir?: string }): string[] => {
	const home = os.homedir();
	const xdg = process.env.XDG_CONFIG_HOME;
	const users = `${process.env.SystemDrive ?? "C:"}\\Users`;
	const configured = cfg.dataDir?.trim();
	const roots =
		process.platform === "win32"
			? listDir(users)
					.filter((name) => !NOT_A_USER.has(name.toLowerCase()))
					.map((name) => path.join(users, name, "AppData", "Roaming"))
			: [...(xdg ? [xdg] : []), path.join(home, ".config")];
	return [
		...(configured ? [configured] : []),
		...roots.flatMap((root) => FOLDERS.map((name) => path.join(root, name))),
		...(process.platform === "win32"
			? []
			: [
					path.join(
						home,
						"snap",
						"hydralauncher",
						"current",
						".config",
						"hydralauncher",
					),
				]),
	];
};

/** Every `hydra-db` folder Hydra may use, reachable or not. */
export const dbDirs = (cfg: { dataDir?: string }): string[] => [
	...new Set(dataDirs(cfg).map((dir) => path.join(dir, "hydra-db"))),
];

/** The `hydra-db` folders this process can read. */
export const readableDbs = (cfg: { dataDir?: string }): string[] =>
	dbDirs(cfg).filter((dir) => dirAccess(dir) === "ok");

/** The files in `db` as Hydra last left them, without one Hydra is deleting right now. */
const filesOf = (
	db: string,
): Array<{ name: string; size: number; at: number }> =>
	listDir(db).flatMap((name) => {
		try {
			const st = fs.statSync(path.join(db, name));
			return st.isFile() ? [{ name, size: st.size, at: st.mtimeMs }] : [];
		} catch {
			return [];
		}
	});

/** Changes with every write to `db`. */
export const stampOf = (db: string): string => JSON.stringify(filesOf(db));

const lastWrite = (db: string): number =>
	Math.max(0, ...filesOf(db).map((file) => file.at));

/**
 * The `hydra-db` in use: the configured one, else the one written last. Hydra 5 copies Hydra 4's
 * at its first start and leaves the original in place, and a player can go back to Hydra 4.
 */
export const findDb = (cfg: { dataDir?: string }): string | undefined => {
	const readable = readableDbs(cfg);
	const configured = cfg.dataDir?.trim();
	if (configured && readable[0] === path.join(configured, "hydra-db")) {
		return readable[0];
	}
	return readable
		.map((db) => ({ db, at: lastWrite(db) }))
		.sort((a, b) => b.at - a.at)[0]?.db;
};

/** Is `db` Hydra 5's? */
export const isNeo = (db: string | undefined): boolean =>
	!!db && path.basename(path.dirname(db)) === FOLDERS[0];

const parsed = <T>(value: string): T | undefined => {
	try {
		return JSON.parse(value) as T;
	} catch {
		return undefined;
	}
};

/** Records under one sublevel, keyed `<shop>:<objectId>` as Hydra keys them. */
const sublevel = <T>(
	rows: ReturnType<typeof readLevelDb>,
	name: string,
): Map<string, Seen<T>> => {
	const prefix = `!${name}!`;
	const out = new Map<string, Seen<T>>();
	for (const [key, row] of rows) {
		if (!key.startsWith(prefix)) continue;
		const record = parsed<T>(row.value);
		if (record) out.set(key.slice(prefix.length), { seq: row.seq, record });
	}
	return out;
};

const records = <T>(seen: Map<string, Seen<T>>): Map<string, T> =>
	new Map([...seen].map(([key, { record }]) => [key, record]));

/** The boards the host knows, as Steam's store pages key them. */
const BOARDS = { esrb: "ESRB", pegi: "PEGI", usk: "USK" } as const;

/**
 * `ratings` of a Steam store page, `{ pegi: { rating: "16" }, … }`, as the host names them. One
 * the host has no name for is left out: it would take the whole title with it.
 */
export const ratingsOf = (ratings: unknown): AgeRating[] => {
	const boards = (ratings ?? {}) as Record<
		string,
		{ rating?: unknown } | undefined
	>;
	return Object.entries(BOARDS).flatMap(([key, board]) => {
		const said = boards[key]?.rating;
		if (typeof said !== "string" || !said.trim()) return [];
		const rating = said.trim().toUpperCase();
		return [`${board} ${rating === "E10" ? "E10+" : rating}`].filter(
			Schema.is(AgeRating),
		);
	});
};

/** What a store page tells of a game. A classics page names the system as `platform`. */
export type PageMeta = Pick<
	ProviderEntry,
	| "platform"
	| "description"
	| "developer"
	| "publisher"
	| "release_year"
	| "genres"
	| "age_ratings"
>;

const ENTITIES: Record<string, string> = {
	amp: "&",
	lt: "<",
	gt: ">",
	quot: '"',
	apos: "'",
	nbsp: " ",
};

const text = (v: unknown): string | undefined =>
	typeof v === "string" && v.trim() ? v.trim() : undefined;

/** A store page's HTML as one line of plain text. */
const plain = (v: unknown): string | undefined =>
	text(
		text(v)
			?.replace(/<[^>]*>/g, " ")
			.replace(/&#(\d{1,6});/g, (_, n) => String.fromCodePoint(Number(n)))
			.replace(/&([a-z]+);/g, (all, name) => ENTITIES[name] ?? all)
			.replace(/\s+/g, " "),
	);

const texts = (v: unknown, of: (item: unknown) => unknown = (i) => i) =>
	(Array.isArray(v) ? v : []).flatMap((item) => plain(of(item)) ?? []);

/** A Steam page keeps its blurb in `short_description`, a classics page in `about_the_game`. */
export const metaOf = (page: Record<string, unknown>): PageMeta => {
	const field = (v: unknown, key: string) =>
		(v as Record<string, unknown> | null | undefined)?.[key];
	const description =
		plain(page.short_description) ?? plain(page.about_the_game);
	const developer = texts(page.developers).join(", ");
	const publisher = texts(page.publishers).join(", ");
	// The date is written in the page's language; the year is four digits in each.
	const year = /(?<!\d)(?:19|20)\d\d(?!\d)/.exec(
		text(field(page.release_date, "date")) ?? "",
	)?.[0];
	// Steam's genres have a `description`, the classics' a `name`.
	const genres = texts(
		page.genres,
		(g) => field(g, "description") ?? field(g, "name"),
	);
	const ages = ratingsOf(page.ratings);
	const platform = text(page.platform);
	return {
		...(platform ? { platform } : {}),
		...(description ? { description } : {}),
		...(developer ? { developer } : {}),
		...(publisher ? { publisher } : {}),
		...(year ? { release_year: Number(year) } : {}),
		...(genres.length > 0 ? { genres } : {}),
		// A host that knows no ratings ignores them.
		...(ages.length > 0 ? { age_ratings: ages } : {}),
	};
};

/** Where a title's pictures and store page are filed: under its match, else under itself. */
const catalogueKey = (key: string, g: HydraGame): string => {
	const match = g.catalogueGame;
	return match?.shop && match.objectId
		? `${match.shop}:${match.objectId}`
		: key;
};

/**
 * The store pages of `games`. Hydra keeps one per game and language it showed; the one written
 * last wins, field by field. A page is long, so only a library game's is parsed.
 */
const storePages = (
	rows: ReturnType<typeof readLevelDb>,
	games: ReadonlyMap<string, HydraGame>,
): Map<string, PageMeta> => {
	const prefix = "!gameShopCache!";
	const wanted = new Set([...games].map(([key, g]) => catalogueKey(key, g)));
	const out = new Map<string, PageMeta>();
	const pages = [...rows]
		.filter(([key]) => key.startsWith(prefix))
		.sort(([, a], [, b]) => a.seq - b.seq);
	for (const [key, row] of pages) {
		const game = key.slice(prefix.length).split(":").slice(0, 2).join(":");
		if (!wanted.has(game)) continue;
		const page = parsed<Record<string, unknown>>(row.value);
		if (page) out.set(game, { ...out.get(game), ...metaOf(page) });
	}
	return out;
};

export const readLibrary = (db: string): HydraLibrary => {
	const rows = readLevelDb(db, [
		"!games!",
		"!downloads!",
		"!gameShopAssets!",
		"!gameShopCache!",
		"!artworkSelection!",
	]);
	const games = records(sublevel<HydraGame>(rows, "games"));
	return {
		games,
		pages: storePages(rows, games),
		downloads: sublevel<HydraDownload>(rows, "downloads"),
		assets: records(sublevel<HydraAssets>(rows, "gameShopAssets")),
		artwork: records(sublevel<HydraArtwork>(rows, "artworkSelection")),
	};
};

export const readDownloads = (db: string): Map<string, Seen<HydraDownload>> =>
	sublevel<HydraDownload>(readLevelDb(db, ["!downloads!"]), "downloads");

/** The picture types the host serves. Hydra also takes a video as a cover. */
const PICTURE = /\.(?:jpe?g|png|webp|gif|bmp|ico|tga)$/i;

/** A picture's address for the host: a URL, or the file Hydra wrote as `local:<path>`. */
const picture = (v: string | null | undefined): string | undefined => {
	if (!v) return undefined;
	if (/^https?:\/\//.test(v)) {
		return /\.(?:webm|mp4)(?:\?|$)/i.test(v) ? undefined : v;
	}
	const file = v.startsWith("local:") ? v.slice("local:".length) : "";
	return PICTURE.test(file) && path.isAbsolute(file)
		? fileUrl(file)
		: undefined;
};

/** The ROM a classics title starts from, the way Hydra picks it. */
const romOf = (g: HydraGame): string | undefined =>
	g.selectedDiscPath || g.discs?.find((d) => d.path)?.path || undefined;

/** The file Hydra starts the title from; none means its files aren't ready. */
export const runnable = (g: HydraGame): string | undefined =>
	g.shop === "launchbox" ? romOf(g) : g.executablePath || undefined;

/** What the host's Hydra is, which decides how the host starts it. */
export interface Launchers {
	readonly platform: NodeJS.Platform;
	/** Hydra 5 is the one in use. */
	readonly neo: boolean;
	/** Linux: Hydra 4's package is still installed beside Hydra 5's and answers Hydra's link. */
	readonly linkIsOld: boolean;
}

/**
 * Hydra's link reaches it however it is installed, so only Hydra 5 behind an old link starts by
 * name. A Hydra that wasn't running then stays the launch's own process, and the host can't tell
 * that the game ended.
 */
const startsByName = ({ platform, neo, linkIsOld }: Launchers): boolean =>
	platform === "linux" && neo && linkIsOld;

const gameTemplate = (launchers: Launchers) =>
	launchers.platform === "win32"
		? "open-windows"
		: startsByName(launchers)
			? "run"
			: "open";

const detectOf = (
	g: HydraGame,
	file: string,
	d: HydraDownload | undefined,
	launchers: Launchers,
): ProviderEntry["detect"] => {
	// A Windows host knows an emulator by the ROM on its command line, so the file counts too.
	if (g.shop === "launchbox")
		return { install_dir: path.dirname(file), exe: file };
	// A launcher exe often starts the real game from a subfolder of the download.
	const folder =
		d?.downloadPath && d.folderName
			? path.join(d.downloadPath, d.folderName)
			: undefined;
	const umu = launchers.platform === "linux" && /\.exe$/i.test(file);
	return {
		install_dir:
			folder && file.startsWith(folder + path.sep)
				? folder
				: path.dirname(file),
		exe: file,
		// Hydra runs Windows games on Linux through umu, which stamps this on the game.
		...(umu
			? { env_marker: { key: "GAMEID", value: `umu-${g.objectId}` } }
			: {}),
	};
};

/** A title's pictures, in the order Hydra picks them: the player's own, the store's, Steam's. */
const artOf = (
	key: string,
	g: HydraGame,
	lib: HydraLibrary,
): ProviderEntry["art"] => {
	const store = catalogueKey(key, g);
	const a = lib.assets.get(store);
	const picked = lib.artwork.get(key)?.selected;
	const appid = store.startsWith("steam:")
		? Number(store.slice(6))
		: Number.NaN;
	const steam = (kind: ArtKind) =>
		Number.isSafeInteger(appid) ? steamCdnUrl(appid, kind) : undefined;
	const wide = picture(a?.libraryImageUrl) ?? picture(g.libraryImageUrl);
	return {
		portrait:
			picture(g.customCoverImageUrl) ??
			picture(picked?.grid?.url) ??
			picture(a?.coverImageUrl) ??
			picture(g.coverImageUrl) ??
			steam("portrait") ??
			wide ??
			null,
		hero:
			picture(g.customHeroImageUrl) ??
			picture(picked?.hero?.url) ??
			picture(a?.libraryHeroImageUrl) ??
			picture(g.libraryHeroImageUrl) ??
			steam("hero") ??
			null,
		logo:
			picture(g.customLogoImageUrl) ??
			picture(picked?.logo?.url) ??
			picture(a?.logoImageUrl) ??
			picture(g.logoImageUrl) ??
			steam("logo") ??
			null,
		header: wide ?? steam("header") ?? null,
	};
};

/** Where Steam puts the games it installs, in every library folder and on every system. */
const STEAM_LIBRARY = /[\\/]steamapps[\\/]common[\\/]/i;

/**
 * Every title with files on disk, and every one Hydra is still downloading. A title Hydra
 * only lists, with no download, has nothing the host could start or wait for, and one the
 * player hid in Hydra stays hidden. Without `steamGames`, a game Steam installed is left out.
 */
export const toEntries = (
	lib: HydraLibrary,
	launchers: Launchers,
	steamGames = true,
): ProviderEntry[] => {
	const out: ProviderEntry[] = [];
	for (const [key, g] of lib.games) {
		if (g.isDeleted || (g.isConcealed ?? g.isHidden)) continue;
		if (!g.shop || !g.objectId) continue;
		if (!ID.test(g.shop) || !ID.test(g.objectId)) continue;
		const download = lib.downloads.get(key)?.record;
		const file = runnable(g);
		if (!file && (!download || download.status === "removed")) continue;
		if (!steamGames && file && STEAM_LIBRARY.test(file)) continue;
		const page = lib.pages.get(catalogueKey(key, g));
		out.push({
			...page,
			external_id: key,
			title: text(g.title) ?? g.objectId,
			launch: {
				kind: "exec",
				value: gameTemplate(launchers),
				args: [
					{ name: "shop", value: g.shop },
					{ name: "game", value: g.objectId },
				],
			},
			art: artOf(key, g, lib),
			platform:
				g.shop === "launchbox" ? (g.platform ?? page?.platform ?? null) : "PC",
			...(g.shop === "steam" ? { ids: { steam: g.objectId } } : {}),
			...(file
				? { detect: detectOf(g, file, download, launchers) }
				: {
						install: {
							state: "missing" as const,
							...(download?.fileSize ? { size_bytes: download.fileSize } : {}),
						},
					}),
		});
	}
	return out;
};

/** Hydra's own program, whose window ends the wait a tile's launch shows. */
const programOf = ({ platform, neo }: Launchers): string =>
	platform === "win32"
		? neo
			? "Hydra Neo.exe"
			: "Hydra.exe"
		: neo
			? "hydra"
			: "hydralauncher";

/**
 * Hydra's own tiles: its window and its Big Picture mode. Big Picture opens from Hydra's command
 * line alone, and the host finds that program itself: on Windows in the user's profile, on Linux
 * by the desktop entry that handles Hydra's link.
 */
export const launcherEntries = (
	cfg: { launcher?: boolean; bigPicture?: boolean },
	launchers: Launchers,
): ProviderEntry[] => {
	const { platform } = launchers;
	const tile = (
		external_id: string,
		title: string,
		launch: NonNullable<ProviderEntry["launch"]>,
	): ProviderEntry => ({
		external_id,
		title,
		role: "launcher",
		icon: "hydra",
		launch,
		detect: { process_name: programOf(launchers) },
		platform: "PC",
	});
	const window =
		platform === "win32"
			? "window-windows"
			: startsByName(launchers)
				? "run-window"
				: "window";
	return [
		...(cfg.launcher !== false
			? [tile("launcher", "Hydra", { kind: "exec", value: window })]
			: []),
		...(cfg.bigPicture !== false &&
		(platform === "linux" || platform === "win32")
			? [
					tile("big-picture", "Hydra Big Picture", {
						kind: "launcher_ui",
						value: "hydra-big-picture",
					}),
				]
			: []),
	];
};

/** Hydra keeps writing an active download every 2 s; this long without a write, it isn't running. */
export const STALE_MS = 30_000;

/** What the host is told about one Hydra download; `stale` means Hydra stopped writing it. */
export const rowOf = (
	externalId: string,
	d: HydraDownload,
	stale: boolean,
): DownloadRow => {
	const total = d.fileSize && d.fileSize > 0 ? d.fileSize : undefined;
	const doneBytes = Math.max(0, d.bytesDownloaded ?? 0);
	const base = {
		externalId,
		doneBytes,
		...(total ? { totalBytes: total } : {}),
	};
	if (d.extracting || d.status === "extracting") {
		const pct = Math.round((d.extractionProgress ?? 0) * 100);
		return { ...base, state: "installing", phase: `Extracting ${pct}%` };
	}
	switch (d.status) {
		case "active":
			return stale
				? { ...base, state: "paused", phase: "Hydra isn't running" }
				: { ...base, state: "downloading" };
		case "complete":
		case "seeding":
			return { ...base, doneBytes: total ?? doneBytes, state: "done" };
		case "error":
			return {
				...base,
				state: "failed",
				error: "Hydra stopped the download. Retry it in Hydra.",
			};
		case "removed":
			return { ...base, state: "cancelled" };
		default:
			return { ...base, state: d.queued ? "queued" : "paused" };
	}
};

const terminal = (row: DownloadRow) =>
	row.state === "done" || row.state === "failed" || row.state === "cancelled";

/** Per download: its last write, when that write was first seen, and the row last sent. */
export type DownloadMemory = Map<
	string,
	{ seq: number; at: number; row: DownloadRow }
>;

/**
 * The rows to send after one read of Hydra's downloads. A row goes out when it changes; a
 * finished or failed download goes out only when it was seen running, so a restart doesn't
 * list every old download again. A download Hydra drops counts as cancelled.
 */
export const downloadChanges = (
	downloads: Map<string, Seen<HydraDownload>>,
	memory: DownloadMemory,
	now: number,
): DownloadRow[] => {
	const out: DownloadRow[] = [];
	for (const [key, { seq, record }] of downloads) {
		const was = memory.get(key);
		const at = was && was.seq === seq ? was.at : now;
		const row = rowOf(key, record, now - at > STALE_MS);
		memory.set(key, { seq, at, row });
		if (was ? same(was.row, row) : terminal(row)) continue;
		if (terminal(row) && was && terminal(was.row)) continue;
		out.push(row);
	}
	for (const [key, was] of memory) {
		if (downloads.has(key)) continue;
		memory.delete(key);
		if (!terminal(was.row)) {
			out.push({
				externalId: key,
				state: "cancelled",
				doneBytes: was.row.doneBytes,
			});
		}
	}
	return out;
};

const same = (a: DownloadRow, b: DownloadRow) =>
	a.state === b.state &&
	a.doneBytes === b.doneBytes &&
	a.totalBytes === b.totalBytes &&
	a.phase === b.phase &&
	a.error === b.error;

/**
 * Why the host can't have Hydra download a title, or `undefined` when Hydra already is. Hydra
 * has no way to start a download from outside, so a title is only ever waited for.
 */
export const startRefusal = (
	game: HydraGame | undefined,
	row: DownloadRow | undefined,
): string | undefined => {
	if (
		row?.state === "downloading" ||
		row?.state === "queued" ||
		row?.state === "installing"
	) {
		return undefined;
	}
	if (row?.phase === "Hydra isn't running") {
		return "Hydra isn't running. Start Hydra to resume the download.";
	}
	if (row?.state === "paused")
		return "the download is paused in Hydra. Resume it there.";
	if (row?.state === "failed")
		return "Hydra stopped the download. Retry it in Hydra.";
	if (row?.state === "done") {
		return game && runnable(game)
			? "Hydra just finished it. Start it again in a moment."
			: "Hydra doesn't know which file starts the game yet. Choose it on the game's page in Hydra.";
	}
	return "Hydra starts downloads itself. Pick a download for this game in Hydra.";
};
