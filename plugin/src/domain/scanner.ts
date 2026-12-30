// The ROM scanner (design §5): walk a ROM root, apply excludes, and reduce the file tree to launchable
// candidates — folding multi-disc `.m3u` playlists and `.cue`/`.gdi` sheets so a disc set is ONE entry,
// not one per track. The filesystem is injected (`ScanFs`): the disk, or a listing a network folder
// gave, so the scan itself stays synchronous.

import * as fs from "node:fs";
import * as nodePath from "node:path";
import type { Platform } from "@rom-manager/contract";

/** A directory entry the walker sees. */
export interface DirEnt {
	name: string;
	isDir: boolean;
	isFile: boolean;
}

/** The filesystem surface the scanner needs — injected for tests. */
export interface ScanFs {
	readDir(dir: string): DirEnt[];
	readText(file: string): string;
}

/**
 * What a remote library (RomM) knows about a title that a file name cannot: its own identity,
 * its name, catalog ids and art. A candidate carrying this is listed and launched like a local
 * one; only the files may still be on the server.
 */
export interface RemoteTitle {
	/** Replaces the path-derived `external_id`: `romm/<server host>/<rom id>`. */
	externalId: string;
	title: string;
	ids?: Record<string, string>;
	description?: string;
	developer?: string;
	publisher?: string;
	releaseYear?: number;
	genres?: string[];
	players?: number;
	/** As the host names them, `PEGI 12`. */
	ageRatings?: string[];
	region?: string;
	art?: { portrait?: string; hero?: string };
	/** Whether its files are in the download folder yet, for the host's install and remove. */
	install?: {
		state: "installed" | "missing";
		size_bytes?: number;
		target?: string;
	};
}

/** One launchable candidate produced by the scan. */
export interface RomCandidate {
	platform: string;
	/** The root directory this file was found under. */
	rootDir: string;
	/**
	 * Absolute path to hand the emulator: the `.m3u`/`.cue`/`.gdi`, the ROM itself, or — for a
	 * folder-shaped platform — the marker file inside the game folder (or the folder itself, per
	 * {@link FolderShape.launch}).
	 */
	absPath: string;
	/**
	 * POSIX path relative to `rootDir` — the `external_id` suffix, and therefore the entry's
	 * identity. For a folder-shaped title this is the GAME FOLDER, not the marker inside it: the
	 * folder is what the operator sees and renames, while `PS3_GAME/USRDIR/EBOOT.BIN` is identical
	 * for every PS3 game on the box.
	 */
	relPath: string;
	/** Lowercase extension of `absPath` (e.g. `.sfc`); `""` when the launch target is a directory. */
	ext: string;
	/**
	 * The name fed to the title parser: a file's basename without extension. A folder-shaped title
	 * uses the game folder's own name, the only human-readable one a PS3/Wii U/Vita dump carries,
	 * unless its launch file carries a Switch title id.
	 */
	stem: string;
	/** True for `.zip`/`.7z` — gated on emulator archive support at reconcile time. */
	isArchive: boolean;
	/** True when this title is a directory on disk (a folder-shaped platform matched a marker). */
	isFolder: boolean;
	/**
	 * The directory the title lives in — the matched game folder, or the ROM file's own directory.
	 * Published to the host as `detect.install_dir`, which is how it recognizes the running game
	 * when the launch command hands off (a `flatpak run`, a front-end starting the emulator).
	 */
	gameDir: string;
	/** Present for a title listed by a remote library rather than found on disk. */
	remote?: RemoteTitle;
	/** Present for a title on disk that a RomM server lists too: whose saves it shares. */
	linked?: {
		readonly externalId: string;
		/** Another title on this host already stands for the same game. */
		readonly extra?: boolean;
	};
}

const ARCHIVE_EXT = new Set([".zip", ".7z"]);
const SHEET_EXT = new Set([".cue", ".gdi", ".ccd", ".mds"]);
const TRACK_EXT = new Set([".bin", ".img", ".sub", ".raw"]);

const lc = (s: string): string => s.toLowerCase();
const extOf = (name: string): string => lc(nodePath.extname(name));
const stemOf = (name: string): string =>
	nodePath.basename(name, nodePath.extname(name));
const toPosix = (p: string): string => p.split(nodePath.sep).join("/");

// ---------------------------------------------------------------- glob excludes

/** Convert a gitignore-ish glob to an anchored regex (`**` = any depth, `*` = within a segment, `?`). */
const globToRegex = (glob: string): RegExp => {
	let re = "";
	for (let i = 0; i < glob.length; i++) {
		const c = glob[i];
		if (c === "*") {
			if (glob[i + 1] === "*") {
				re += ".*";
				i++;
				if (glob[i + 1] === "/") i++; // `**/` swallows the slash
			} else {
				re += "[^/]*";
			}
		} else if (c === "?") {
			re += "[^/]";
		} else if (c && "\\^$.|+()[]{}".includes(c)) {
			re += `\\${c}`;
		} else {
			re += c;
		}
	}
	return new RegExp(`^${re}$`, "i");
};

/**
 * gitignore-ish evaluation: patterns are excludes; a `!`-prefixed pattern re-includes. Last match
 * wins. A bare pattern with no `/` matches the basename at any depth (like gitignore).
 */
export const makeExcluder = (
	patterns: string[] | undefined,
): ((relPath: string) => boolean) => {
	if (!patterns || patterns.length === 0) return () => false;
	const compiled = patterns.map((p) => {
		const negate = p.startsWith("!");
		const body = negate ? p.slice(1) : p;
		const anchored = body.includes("/");
		return {
			negate,
			re: globToRegex(anchored ? body : `**/${body}`),
			bare: body,
		};
	});
	return (relPath: string): boolean => {
		let excluded = false;
		for (const { negate, re } of compiled) {
			if (re.test(relPath)) excluded = !negate;
		}
		return excluded;
	};
};

// ---------------------------------------------------------------- folder shapes

/** `readDir` that answers `[]` for anything unreadable — a permission-denied dir is not a crash. */
const readDirSafe = (fsx: ScanFs, dir: string): DirEnt[] => {
	try {
		return fsx.readDir(dir);
	} catch {
		return [];
	}
};

/** How far a `**` in a marker may descend before we stop looking. */
const MARKER_WILDCARD_DEPTH = 6;

/**
 * Resolve one marker glob against `dir`, segment by segment, and return the absolute path of the
 * first FILE it matches.
 *
 * Deliberately structural rather than "walk the subtree and match paths": a PS3 game folder holds
 * thousands of files, and every candidate directory would pay for a full enumeration just to learn
 * whether `PS3_GAME/USRDIR/EBOOT.BIN` exists. This reads only the directories the marker names.
 */
export const resolveMarker = (
	fsx: ScanFs,
	dir: string,
	marker: string,
): string | undefined => {
	const segments = marker.split("/").filter((s) => s.length > 0);
	const step = (
		at: string,
		segs: string[],
		depth: number,
	): string | undefined => {
		const head = segs[0];
		if (head === undefined) return undefined;
		const rest = segs.slice(1);
		if (head === "**") {
			// Match the remainder here first (`**` may span zero segments), then descend.
			if (rest.length > 0) {
				const here = step(at, rest, depth);
				if (here !== undefined) return here;
			}
			if (depth >= MARKER_WILDCARD_DEPTH) return undefined;
			for (const ent of readDirSafe(fsx, at)) {
				if (!ent.isDir) continue;
				const found = step(nodePath.join(at, ent.name), segs, depth + 1);
				if (found !== undefined) return found;
			}
			return undefined;
		}
		const re = globToRegex(head);
		for (const ent of readDirSafe(fsx, at)) {
			if (!re.test(ent.name)) continue;
			const abs = nodePath.join(at, ent.name);
			if (rest.length === 0) {
				if (ent.isFile) return abs;
				continue;
			}
			if (ent.isDir) {
				const found = step(abs, rest, depth);
				if (found !== undefined) return found;
			}
		}
		return undefined;
	};
	return step(dir, segments, 0);
};

/**
 * Whether a matched folder is a Wii U update or DLC rather than a game: `code/app.xml` names the
 * title, and type `0005000E` is an update, `0005000C` a DLC. Neither boots alone.
 */
const isWiiUAddOn = (fsx: ScanFs, markerPath: string): boolean => {
	try {
		const xml = fsx.readText(
			nodePath.join(nodePath.dirname(markerPath), "app.xml"),
		);
		const id = /<title_id[^>]*>\s*([0-9a-f]{16})/i
			.exec(xml)?.[1]
			?.toLowerCase();
		return (
			id?.startsWith("0005000e") === true || id?.startsWith("0005000c") === true
		);
	} catch {
		return false;
	}
};

/** A directory the folder pass claimed as exactly one game. */
interface FolderHit {
	/** The game's own directory. */
	dir: string;
	/** What to hand the emulator (the marker file, or `dir` itself). */
	launchPath: string;
}

/**
 * Walk directories looking for game folders, and **stop descending the moment one matches** — that
 * pruning is what keeps a PS3 library from emitting one candidate per file inside every game, and
 * what makes the file pass below cheap.
 */
const scanFolderShape = (
	fsx: ScanFs,
	rootDir: string,
	platform: Platform,
	exclude: (rel: string) => boolean,
): { hits: FolderHit[]; claimed: Set<string> } => {
	const spec = platform.folder;
	const hits: FolderHit[] = [];
	const claimed = new Set<string>();
	if (!spec || spec.markers.length === 0) return { hits, claimed };
	const maxDepth = spec.maxDepth ?? 4;
	const minDepth = spec.minDepth ?? 0;
	const wantsFolder = spec.launch === "folder";

	const recurse = (dir: string, depth: number): void => {
		if (depth >= minDepth) {
			for (const marker of spec.markers) {
				const found = resolveMarker(fsx, dir, marker);
				if (found !== undefined) {
					// An add-on stays claimed, so its files never list as games of their own.
					if (!isWiiUAddOn(fsx, found)) {
						hits.push({ dir, launchPath: wantsFolder ? dir : found });
					}
					claimed.add(dir);
					return; // this directory IS the game — nothing below it is a separate title
				}
			}
		}
		if (depth >= maxDepth) return;
		for (const ent of readDirSafe(fsx, dir)) {
			if (!ent.isDir) continue;
			const abs = nodePath.join(dir, ent.name);
			const rel = toPosix(nodePath.relative(rootDir, abs));
			if (exclude(`${rel}/`)) continue;
			recurse(abs, depth + 1);
		}
	};
	recurse(rootDir, 0);
	return { hits, claimed };
};

// ---------------------------------------------------------------- walk

interface FileRec {
	absPath: string;
	relPath: string; // posix, relative to root
	dir: string; // absolute dir
	name: string;
	ext: string;
}

/**
 * Recursively enumerate files under `rootDir`, applying excludes. Symlinked dirs are not followed.
 * `skipDir` prunes whole subtrees — the folder pass uses it so the insides of a claimed game folder
 * never become candidates of their own.
 */
const walk = (
	fsx: ScanFs,
	rootDir: string,
	exclude: (rel: string) => boolean,
	skipDir: (abs: string) => boolean = () => false,
): FileRec[] => {
	const out: FileRec[] = [];
	const recurse = (dir: string): void => {
		let ents: DirEnt[];
		try {
			ents = fsx.readDir(dir);
		} catch {
			return;
		}
		for (const ent of ents) {
			const abs = nodePath.join(dir, ent.name);
			const rel = toPosix(nodePath.relative(rootDir, abs));
			if (ent.isDir) {
				if (exclude(`${rel}/`)) continue;
				if (skipDir(abs)) continue;
				recurse(abs);
			} else if (ent.isFile) {
				if (exclude(rel)) continue;
				out.push({
					absPath: abs,
					relPath: rel,
					dir,
					name: ent.name,
					ext: extOf(ent.name),
				});
			}
		}
	};
	recurse(rootDir);
	return out;
};

// ---------------------------------------------------------------- disc folding

/** Parse the disc/track paths referenced by an `.m3u` (non-comment lines) or a `.cue`/`.gdi` sheet. */
const parseReferences = (fsx: ScanFs, file: FileRec): string[] => {
	let text: string;
	try {
		text = fsx.readText(file.absPath);
	} catch {
		return [];
	}
	const refs: string[] = [];
	if (file.ext === ".m3u") {
		for (const line of text.split(/\r?\n/)) {
			const t = line.trim();
			if (t && !t.startsWith("#")) refs.push(t);
		}
	} else if (
		file.ext === ".cue" ||
		file.ext === ".ccd" ||
		file.ext === ".mds"
	) {
		for (const m of text.matchAll(/FILE\s+"([^"]+)"/gi)) {
			if (m[1]) refs.push(m[1]);
		}
	} else if (file.ext === ".gdi") {
		// GDI: `<track> <lba> <type> <sectorSize> <filename> <offset>` — filename may be quoted.
		for (const line of text.split(/\r?\n/)) {
			const m = /(?:"([^"]+)"|(\S+\.(?:bin|raw|iso)))/i.exec(line.trim());
			const f = m?.[1] ?? m?.[2];
			if (f) refs.push(f);
		}
	}
	// Resolve each reference relative to the sheet's directory, as a posix path key.
	return refs.map((r) => nodePath.join(file.dir, r));
};

/**
 * Fold disc images: `.m3u` playlists become one entry (their discs hidden); `.cue`/`.gdi` sheets become
 * one entry (their tracks hidden); sheets referenced by a playlist are hidden too. Everything else that
 * matches the platform's extensions is a loose candidate.
 */
const foldDiscs = (
	fsx: ScanFs,
	files: FileRec[],
	platform: Platform,
): FileRec[] => {
	const referencedByM3u = new Set<string>();
	const referencedBySheet = new Set<string>();
	for (const f of files) {
		if (f.ext === ".m3u") {
			for (const r of parseReferences(fsx, f)) referencedByM3u.add(r);
		}
	}
	// Parse EVERY sheet for its tracks (even a sheet that a playlist references) so a `.bin` behind a
	// cue is always hidden — whether the cue stands alone or lives inside an `.m3u`.
	for (const f of files) {
		if (SHEET_EXT.has(f.ext)) {
			for (const r of parseReferences(fsx, f)) referencedBySheet.add(r);
		}
	}
	const extSet = new Set(platform.extensions.map(lc));
	const out: FileRec[] = [];
	for (const f of files) {
		if (referencedByM3u.has(f.absPath)) continue; // disc within a playlist
		if (referencedBySheet.has(f.absPath)) continue; // track behind a sheet
		if (f.ext === ".m3u") {
			out.push(f);
			continue;
		}
		if (SHEET_EXT.has(f.ext)) {
			out.push(f); // a standalone sheet (its tracks are hidden above)
			continue;
		}
		if (TRACK_EXT.has(f.ext) && !extSet.has(f.ext)) continue; // orphan track, not a platform ROM ext
		if (ARCHIVE_EXT.has(f.ext) || extSet.has(f.ext)) out.push(f);
	}
	return out;
};

// ---------------------------------------------------------------- scan

/**
 * Scan one ROM root into candidates. `platform` is the resolved platform for `rootDir`.
 *
 * Two passes, in this order and for this reason: the **folder** pass claims whole game directories
 * and prunes them, then the **file** pass runs over what is left. Several systems are genuinely both
 * shapes at once — a Wii U library holds unpacked `code/*.rpx` game folders next to single-file
 * `.wua` dumps — and doing folders first is what stops one game being counted twice.
 */
export const scanRoot = (
	fsx: ScanFs,
	rootDir: string,
	platform: Platform,
	excludes: string[] | undefined,
): RomCandidate[] => {
	const exclude = makeExcluder(excludes);
	const extSet = new Set(platform.extensions.map(lc));
	const out: RomCandidate[] = [];

	const { hits, claimed } = scanFolderShape(fsx, rootDir, platform, exclude);
	for (const hit of hits) {
		// A root pointed straight at ONE game has no path below the root to name it by; fall back to
		// the root's own directory name so the entry still has a stable id and a title.
		const rel = toPosix(nodePath.relative(rootDir, hit.dir));
		const relPath = rel === "" ? nodePath.basename(rootDir) : rel;
		// A Switch dump named with its 16-digit title id took its name from the game; the folder
		// around it is whatever someone typed ("Zelda SSHD").
		const launchStem = stemOf(hit.launchPath);
		out.push({
			platform: platform.id,
			rootDir,
			absPath: hit.launchPath,
			relPath,
			ext: hit.launchPath === hit.dir ? "" : extOf(hit.launchPath),
			stem: /\[[0-9a-f]{16}\]/i.test(launchStem)
				? launchStem
				: nodePath.basename(hit.dir),
			isArchive: false,
			isFolder: true,
			gameDir: hit.dir,
		});
	}

	const files = walk(fsx, rootDir, exclude, (abs) => claimed.has(abs));
	const chosen = platform.disc
		? foldDiscs(fsx, files, platform)
		: files.filter((f) => ARCHIVE_EXT.has(f.ext) || extSet.has(f.ext));
	for (const f of chosen) {
		out.push({
			platform: platform.id,
			rootDir,
			absPath: f.absPath,
			relPath: f.relPath,
			ext: f.ext,
			stem: stemOf(f.name),
			isArchive: ARCHIVE_EXT.has(f.ext),
			isFolder: false,
			gameDir: f.dir,
		});
	}
	return out;
};

// ---------------------------------------------------------------- listed ScanFs

/** Whether a scan of a `platform` root reads this file's text: a playlist, a sheet, `app.xml`. */
export const readsText = (platform: Platform, name: string): boolean =>
	(platform.disc === true &&
		(extOf(name) === ".m3u" || SHEET_EXT.has(extOf(name)))) ||
	(platform.folder !== undefined && lc(name) === "app.xml");

/**
 * A listing of `root` (`/`-separated paths below it) and the texts fetched from it, as the
 * scanner reads a disk. A folder or text that isn't in the listing reads as unreadable.
 */
export const listedScanFs = (
	root: string,
	entries: ReadonlyArray<{ readonly path: string; readonly dir: boolean }>,
	texts: ReadonlyMap<string, string>,
): ScanFs => {
	const kids = new Map<string, DirEnt[]>([["", []]]);
	for (const e of entries) if (e.dir) kids.set(e.path, []);
	for (const e of entries) {
		const at = e.path.lastIndexOf("/");
		kids.get(at < 0 ? "" : e.path.slice(0, at))?.push({
			name: e.path.slice(at + 1),
			isDir: e.dir,
			isFile: !e.dir,
		});
	}
	const relOf = (p: string) => toPosix(nodePath.relative(root, p));
	return {
		readDir(dir) {
			const found = kids.get(relOf(dir));
			if (!found) throw new Error(`${dir} isn't listed`);
			return found;
		},
		readText(file) {
			const text = texts.get(relOf(file));
			if (text === undefined) throw new Error(`${file} isn't fetched`);
			return text;
		},
	};
};

// ---------------------------------------------------------------- real ScanFs

/** The production filesystem, backed by node fs. Directory reads are cheap and non-recursive here. */
export const realScanFs: ScanFs = {
	readDir(dir) {
		return fs.readdirSync(dir, { withFileTypes: true }).map((d) => ({
			name: d.name,
			isDir: d.isDirectory(),
			isFile: d.isFile(),
		}));
	},
	readText(file) {
		return fs.readFileSync(file, "utf8");
	},
};
