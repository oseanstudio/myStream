// A RomM ROM on this host's disk: which of its files are the game, where each one goes under the
// download folder, the one the emulator opens, and whether the download is complete. A disc set
// with no playlist gets one written, so RetroArch can swap discs.
import * as path from "node:path";
import {
	type FolderError,
	type FolderFs,
	type FolderUnreachable,
	localFolder,
} from "@punktfunk/plugin-kit";
import { Effect } from "effect";
import { type DirEnt, resolveMarker, type ScanFs } from "../scanner.js";
import type { Rom } from "./client.js";

export interface LocalFile {
	/** RomM's file id, for `/api/roms/{id}/files/content/…`; absent when RomM listed no files. */
	readonly id?: number;
	/** Path inside the ROM's folder, `/`-separated. */
	readonly rel: string;
	readonly size: number;
}

/** The add-on kinds a title downloads with its game and installs into the emulator. */
export const ADDON_KINDS = ["update", "dlc"] as const;
export type AddonKind = (typeof ADDON_KINDS)[number];

export interface Layout {
	/** `<download folder>/<platform folder>/<rom id>`. */
	readonly dir: string;
	/** Every file to download: the game's and its add-ons'. */
	readonly files: ReadonlyArray<LocalFile>;
	/** The add-ons among `files`, by kind, as paths under `dir`. */
	readonly addons?: Readonly<Partial<Record<AddonKind, ReadonlyArray<string>>>>;
	/** What the emulator opens, relative to `dir`. */
	readonly target: string;
	/** The target is the file a platform folder marker names. */
	readonly byMarker?: boolean;
	/** Disc images a playlist written at `target` lists, when RomM has none. */
	readonly playlist?: ReadonlyArray<string>;
}

/** Launch targets by preference: a playlist, then a disc image's index, then the image. */
const TARGET_EXTS = [".m3u", ".cue", ".gdi", ".ccd", ".chd", ".pbp", ".iso"];
/** One of these per disc: more than one without a playlist means a multi-disc game. */
const DISC_EXTS = new Set([".cue", ".gdi", ".chd", ".iso"]);

/**
 * The listed files as a directory tree, so a platform's folder markers match them exactly as the
 * scanner matches a game folder on disk (`code/*.rpx`, `PS3_GAME/USRDIR/EBOOT.BIN`).
 */
const treeOf = (rels: ReadonlyArray<string>): ScanFs => ({
	readDir: (dir) => {
		const at = dir.replace(/\\/g, "/").replace(/^\.?\/?/, "");
		const prefix = at === "" ? "" : `${at}/`;
		const seen = new Map<string, DirEnt>();
		for (const rel of rels) {
			if (!rel.startsWith(prefix)) continue;
			const [name, ...below] = rel.slice(prefix.length).split("/");
			if (name) {
				seen.set(name, {
					name,
					isDir: below.length > 0,
					isFile: below.length === 0,
				});
			}
		}
		return [...seen.values()];
	},
	readText: () => "",
});

/** The first file a folder marker names, `/`-separated, or `undefined`. */
const markerFile = (
	rels: ReadonlyArray<string>,
	markers: ReadonlyArray<string>,
): string | undefined => {
	const tree = treeOf(rels);
	for (const m of markers) {
		const hit = resolveMarker(tree, "", m);
		if (hit !== undefined) return hit.replace(/\\/g, "/");
	}
	return undefined;
};

/** A relative path that stays inside its folder, or `undefined`. */
export const safeRel = (rel: string): string | undefined => {
	const parts = rel.split(/[\\/]+/).filter((p) => p !== "" && p !== ".");
	if (parts.length === 0 || parts.some((p) => p === "..")) return undefined;
	if (/^[A-Za-z]:$/.test(parts[0] ?? "")) return undefined;
	return parts.join("/");
};

/** A folder name from RomM's platform folder, kept to a plain word. */
const folderName = (s: string): string =>
	s.replace(/[^A-Za-z0-9._-]+/g, "_") || "roms";

/** `<download folder>/<platform folder>`: where a platform's titles download. */
export const platformDir = (rom: Rom, root: string): string =>
	path.join(root, folderName(rom.platform_fs_slug));

/**
 * The game's files, or `undefined` when none would be safe to write. `markers` are the platform's
 * folder markers: on a folder-shaped system the file one names is what the emulator opens.
 */
export const layoutOf = (
	rom: Rom,
	root: string,
	markers: ReadonlyArray<string> = [],
): Layout | undefined => {
	const dir = path.join(platformDir(rom, root), String(rom.id));
	const base = rom.full_path ?? "";
	const relOf = (f: { full_path: string; file_name: string }) =>
		safeRel(
			base && f.full_path.startsWith(`${base}/`)
				? f.full_path.slice(base.length + 1)
				: f.file_name,
		);
	const listed = (rom.files ?? [])
		// Manuals, patches, soundtracks and the like stay on the server.
		.filter((f) => f.category == null || f.category === "game")
		.map((f) => ({ id: f.id, rel: relOf(f), size: f.file_size_bytes }));
	if (listed.some((f) => f.rel === undefined)) return undefined;
	const extra = (rom.files ?? []).flatMap((f) => {
		const kind = ADDON_KINDS.find((k) => k === f.category);
		const rel = kind ? relOf(f) : undefined;
		return kind && rel
			? [{ kind, id: f.id, rel, size: f.file_size_bytes }]
			: [];
	});
	const addons: Partial<Record<AddonKind, string[]>> = {};
	for (const a of extra) addons[a.kind] = [...(addons[a.kind] ?? []), a.rel];
	const withAddons = (
		l: Omit<Layout, "files" | "addons"> & { files: LocalFile[] },
	): Layout =>
		extra.length === 0
			? l
			: {
					...l,
					files: [
						...l.files,
						...extra.map(({ id, rel, size }) => ({ id, rel, size })),
					],
					addons,
				};
	const files: LocalFile[] =
		listed.length > 0
			? listed.map((f) => ({ id: f.id, rel: f.rel as string, size: f.size }))
			: // A ROM listed without its files is one file named `fs_name`.
				[
					{
						rel: safeRel(rom.fs_name) ?? "",
						size: rom.fs_size_bytes ?? 0,
					},
				];
	if (files.some((f) => f.rel === "")) return undefined;
	const ext = (f: string) => path.extname(f).toLowerCase();
	const sorted = [...files].map((f) => f.rel).sort();
	const marker = markerFile(sorted, markers);
	if (marker) return withAddons({ dir, files, target: marker, byMarker: true });
	const discs = sorted.filter((f) => DISC_EXTS.has(ext(f)));
	if (discs.length > 1 && !sorted.some((f) => ext(f) === ".m3u")) {
		const name = `${folderName(rom.fs_name_no_ext ?? String(rom.id))}.m3u`;
		return withAddons({ dir, files, target: name, playlist: discs });
	}
	const target =
		TARGET_EXTS.map((e) => sorted.find((f) => ext(f) === e)).find(Boolean) ??
		sorted[0];
	return target ? withAddons({ dir, files, target }) : undefined;
};

/** A file's size by absolute path; `undefined` when no file is there. */
export type Sizes = (file: string) => number | undefined;

export const noSizes: Sizes = () => undefined;

/** The sizes of every file under `dirs`, one listing each. A folder that isn't there holds none. */
export const sizesIn = (
	folder: FolderFs,
	dirs: ReadonlyArray<string>,
): Effect.Effect<Sizes, FolderUnreachable> =>
	Effect.forEach(
		dirs,
		(dir) =>
			folder.tree(dir, 32).pipe(
				Effect.map((t) =>
					t.entries.flatMap((e) =>
						e.dir ? [] : [[path.join(dir, e.path), e.size] as const],
					),
				),
				Effect.catch((e: FolderError) =>
					e._tag === "FolderUnreachable" ? Effect.fail(e) : Effect.succeed([]),
				),
			),
		{ concurrency: 4 },
	).pipe(
		Effect.map((lists) => {
			const by = new Map(lists.flat());
			return (file: string) => by.get(path.normalize(file));
		}),
	);

/** The files still missing or short. */
export const missing = (l: Layout, sizes: Sizes): LocalFile[] =>
	l.files.filter((f) => {
		const size = sizes(path.join(l.dir, f.rel));
		return size === undefined || (f.size > 0 && size !== f.size);
	});

/** Every file there at its full size, and the playlist written. */
export const isComplete = (l: Layout, sizes: Sizes): boolean =>
	missing(l, sizes).length === 0 &&
	(!l.playlist || sizes(path.join(l.dir, l.target)) !== undefined);

export const writePlaylist = (
	l: Layout,
	folder: FolderFs = localFolder(),
): Effect.Effect<void, FolderError> =>
	l.playlist
		? folder
				.mkdir(l.dir)
				.pipe(
					Effect.andThen(
						folder.writeFile(
							path.join(l.dir, l.target),
							`${l.playlist.join("\n")}\n`,
						),
					),
				)
		: Effect.void;
