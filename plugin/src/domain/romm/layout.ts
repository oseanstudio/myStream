// A RomM ROM on this host's disk: which of its files are the game, where each one goes under the
// download folder, the one the emulator opens, and whether the download is complete. A disc set
// with no playlist gets one written, so RetroArch can swap discs.
import * as fs from "node:fs";
import * as path from "node:path";
import type { Rom } from "./client.js";

export interface LocalFile {
	/** RomM's file id, for `/api/roms/{id}/files/content/…`; absent when RomM listed no files. */
	readonly id?: number;
	/** Path inside the ROM's folder, `/`-separated. */
	readonly rel: string;
	readonly size: number;
}

export interface Layout {
	/** `<download folder>/<platform folder>/<rom id>`. */
	readonly dir: string;
	readonly files: ReadonlyArray<LocalFile>;
	/** What the emulator opens, relative to `dir`. */
	readonly target: string;
	/** Disc images a playlist written at `target` lists, when RomM has none. */
	readonly playlist?: ReadonlyArray<string>;
}

/** Launch targets by preference: a playlist, then a disc image's index, then the image. */
const TARGET_EXTS = [".m3u", ".cue", ".gdi", ".ccd", ".chd", ".pbp", ".iso"];
/** One of these per disc: more than one without a playlist means a multi-disc game. */
const DISC_EXTS = new Set([".cue", ".gdi", ".chd", ".iso"]);
/** A folder-shaped game's launch file, when the files carry one. */
const MARKERS = [
	"PS3_GAME/USRDIR/EBOOT.BIN",
	"USRDIR/EBOOT.BIN",
	"default.xex",
];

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

/** The game's files, or `undefined` when none would be safe to write. */
export const layoutOf = (rom: Rom, root: string): Layout | undefined => {
	const dir = path.join(root, folderName(rom.platform_fs_slug), String(rom.id));
	const base = rom.full_path ?? "";
	const listed = (rom.files ?? [])
		// Manuals, patches, soundtracks and the like stay on the server.
		.filter((f) => f.category == null || f.category === "game")
		.map((f) => {
			const rel =
				base && f.full_path.startsWith(`${base}/`)
					? f.full_path.slice(base.length + 1)
					: f.file_name;
			return { id: f.id, rel: safeRel(rel), size: f.file_size_bytes };
		});
	if (listed.some((f) => f.rel === undefined)) return undefined;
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
	const marker = sorted.find((f) =>
		MARKERS.some((m) => f.toLowerCase().endsWith(m.toLowerCase())),
	);
	if (marker) return { dir, files, target: marker };
	const discs = sorted.filter((f) => DISC_EXTS.has(ext(f)));
	if (discs.length > 1 && !sorted.some((f) => ext(f) === ".m3u")) {
		const name = `${folderName(rom.fs_name_no_ext ?? String(rom.id))}.m3u`;
		return { dir, files, target: name, playlist: discs };
	}
	const target =
		TARGET_EXTS.map((e) => sorted.find((f) => ext(f) === e)).find(Boolean) ??
		sorted[0];
	return target ? { dir, files, target } : undefined;
};

/** The files still missing or short. */
export const missing = (l: Layout): LocalFile[] =>
	l.files.filter((f) => {
		try {
			const st = fs.statSync(path.join(l.dir, f.rel));
			return !(st.isFile() && (f.size <= 0 || st.size === f.size));
		} catch {
			return true;
		}
	});

/** Every file there at its full size, and the playlist written. */
export const isComplete = (l: Layout): boolean =>
	missing(l).length === 0 &&
	(!l.playlist || fs.existsSync(path.join(l.dir, l.target)));

export const writePlaylist = (l: Layout): void => {
	if (!l.playlist) return;
	fs.mkdirSync(l.dir, { recursive: true });
	fs.writeFileSync(path.join(l.dir, l.target), `${l.playlist.join("\n")}\n`);
};
