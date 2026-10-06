// Where each emulator keeps a game's saves, what in there belongs to every game rather than one,
// and the pure parts of syncing them: a snapshot of those folders around a session, the units
// (a file, or one top-level folder packed as a tar) a session changed, and the three-way call
// between the local copy, the server's copy and the last one both agreed on.
import * as crypto from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import type { DetectedEmulator } from "../emulators.js";
import type { Os } from "../quote.js";
import {
	edenRoots,
	type ReadFile,
	realRead,
	ryujinxRoots,
} from "./switch-saves.js";

/** One folder to watch. `files`: each file is a save. `folders`: each top-level folder is one. */
export interface SaveRoot {
	readonly dir: string;
	readonly shape: "files" | "folders";
	/** Leads this root's save names, so a second root of one shape can tell its saves apart. */
	readonly under?: string;
	/** `folders` only: how many levels down a save folder sits. Default 1. */
	readonly depth?: number;
	/** `folders` only: the paths inside a save folder that are the save; the rest is never touched. */
	readonly keep?: RegExp;
	/** Folders that are not named for their save (Switch): what a unit is called, and where a name goes. */
	readonly naming?: UnitNaming;
	/** The folder under the root that keeps a copy of the unit's data (a working copy), rewritten with a restore. */
	readonly mirror?: (rel: string) => string | undefined;
}

export interface UnitNaming {
	/** The unit's name without `.tar` for the folder `rel` under the root, or `undefined` when it is no save. */
	nameOf(rel: string): string | undefined;
	/**
	 * The folder under the root a server name belongs in, or `undefined` when this host has no place
	 * for it (yet). `all` are the server's names for the title, for a host that takes one over.
	 */
	relOf(name: string, all: ReadonlyArray<string>): string | undefined;
}

export interface SaveSpec {
	readonly roots: ReadonlyArray<SaveRoot>;
	/** Relative paths (`/`-separated) that hold every game's data at once: never synced. */
	readonly shared: ReadonlyArray<RegExp>;
	/**
	 * A save this host has never synced is replaced by the server's, the local one kept as `.bak`.
	 * For an emulator that writes a save the first time a game starts, so a fresh install would
	 * otherwise sit in conflict with the server for good.
	 */
	readonly adopt?: boolean;
}

export interface SaveEnv {
	readonly os: Os;
	readonly home: string;
	readonly appData?: string;
	readonly documents?: string;
	/** Reads a file for the profile and index lookups of Switch emulators; the real disk when absent. */
	readonly readFile?: ReadFile;
}

/** The emulator's own directory, when it was found as a program on disk. */
const exeDir = (
	det: DetectedEmulator | undefined,
	os: Os,
): string | undefined =>
	det?.exePath
		? (os === "windows" ? path.win32 : path.posix).dirname(det.exePath)
		: undefined;

const files = (dir: string): SaveRoot => ({ dir, shape: "files" });
const folders = (dir: string): SaveRoot => ({ dir, shape: "folders" });

/**
 * Where an emulator's config lives, by how it was found: the Flatpak's own dir; on Linux the
 * folder beside a program (portable) then the per-user one; on Windows the same, then the
 * per-user places. A missing candidate costs nothing to list.
 */
export const rootCandidates = (
	det: DetectedEmulator | undefined,
	env: SaveEnv,
	at: {
		flatpak: string;
		native: string;
		portable: ReadonlyArray<string>;
		user: ReadonlyArray<string>;
	},
): string[] => {
	const P = env.os === "windows" ? path.win32 : path.posix;
	const exe = exeDir(det, env.os);
	if (det?.via === "flatpak") return [at.flatpak];
	if (env.os === "linux") {
		return exe ? [P.join(exe, ...at.portable), at.native] : [at.native];
	}
	return [...(exe ? [P.join(exe, ...at.portable)] : []), ...at.user];
};

/**
 * Save locations for `emulator` as it was detected, every candidate included: a missing folder
 * yields nothing, so listing the portable and the per-user place both is harmless. `undefined`
 * when the emulator's saves are not synced yet (a shared image, an unknown layout).
 */
export const saveSpec = (
	emulator: string,
	det: DetectedEmulator | undefined,
	env: SaveEnv,
	layoutDir: string,
): SaveSpec | undefined => {
	const h = env.home;
	const via = det?.via;
	const P = env.os === "windows" ? path.win32 : path.posix;
	const exe = exeDir(det, env.os);
	const docs = env.documents ?? P.join(h, "Documents");
	const appData = env.appData ?? P.join(h, "AppData", "Roaming");
	const pick = (
		flatpak: string,
		native: string,
		portable: ReadonlyArray<string>,
		user: ReadonlyArray<string>,
	): string[] => rootCandidates(det, env, { flatpak, native, portable, user });
	switch (emulator) {
		case "retroarch":
			return {
				roots: pick(
					P.join(h, ".var/app/org.libretro.RetroArch/config/retroarch/saves"),
					P.join(h, ".config/retroarch/saves"),
					["saves"],
					[P.join(appData, "RetroArch", "saves")],
				).map(files),
				shared: [],
			};
		case "pcsx2":
			return {
				roots: pick(
					P.join(h, ".var/app/net.pcsx2.PCSX2/config/PCSX2/memcards"),
					P.join(h, ".config/PCSX2/memcards"),
					["memcards"],
					[P.join(docs, "PCSX2", "memcards")],
				).map(files),
				shared: [/^Mcd00\d\.ps2$/i],
			};
		case "duckstation":
			return {
				roots: pick(
					P.join(
						h,
						".var/app/org.duckstation.DuckStation/data/duckstation/memcards",
					),
					P.join(h, ".local/share/duckstation/memcards"),
					["memcards"],
					[P.join(docs, "DuckStation", "memcards")],
				).map(files),
				shared: [/^shared_card_\d\.mcd$/i],
			};
		case "ppsspp":
			return {
				roots: pick(
					P.join(h, ".var/app/org.ppsspp.PPSSPP/config/ppsspp/PSP/SAVEDATA"),
					P.join(h, ".config/ppsspp/PSP/SAVEDATA"),
					["memstick", "PSP", "SAVEDATA"],
					[P.join(docs, "PPSSPP", "PSP", "SAVEDATA")],
				).map(folders),
				shared: [],
			};
		case "dolphin": {
			const gc = pick(
				P.join(h, ".var/app/org.DolphinEmu.dolphin-emu/data/dolphin-emu/GC"),
				P.join(h, ".local/share/dolphin-emu/GC"),
				["User", "GC"],
				[P.join(docs, "Dolphin Emulator", "GC")],
			).map(files);
			const wii = pick(
				P.join(
					h,
					".var/app/org.DolphinEmu.dolphin-emu/data/dolphin-emu/Wii/title/00010000",
				),
				P.join(h, ".local/share/dolphin-emu/Wii/title/00010000"),
				["User", "Wii", "title", "00010000"],
				[P.join(docs, "Dolphin Emulator", "Wii", "title", "00010000")],
			).map(folders);
			// A disc game that installs a channel (Mario Kart Wii, Wii Fit) saves in this class.
			const channel = pick(
				P.join(
					h,
					".var/app/org.DolphinEmu.dolphin-emu/data/dolphin-emu/Wii/title/00010004",
				),
				P.join(h, ".local/share/dolphin-emu/Wii/title/00010004"),
				["User", "Wii", "title", "00010004"],
				[P.join(docs, "Dolphin Emulator", "Wii", "title", "00010004")],
			).map((dir): SaveRoot => ({ ...folders(dir), under: "00010004" }));
			return {
				roots: [...gc, ...wii, ...channel],
				shared: [
					/^[^/]+\/Card [AB]\.raw$/i,
					/^[^/]+\/MemoryCard[AB]\.[^/]*\.raw$/i,
				],
			};
		}
		case "mgba":
			// Saves land beside the ROM; the ROM itself never changes, so the diff finds only saves.
			return { roots: [files(layoutDir)], shared: [] };
		case "melonds":
			// The host points melonDS's saves into its config (a library may be read-only); one
			// that saves beside the ROM still does so there.
			return {
				roots: [
					files(layoutDir),
					...pick(
						P.join(h, ".var/app/net.kuribo64.melonDS/config/melonDS/saves"),
						P.join(h, ".config/melonDS/saves"),
						["portable", "saves"],
						[P.join(appData, "melonDS", "saves")],
					).map(files),
				],
				shared: [],
			};
		case "rpcs3":
			return {
				roots: pick(
					P.join(
						h,
						".var/app/net.rpcs3.RPCS3/config/rpcs3/dev_hdd0/home/00000001/savedata",
					),
					P.join(h, ".config/rpcs3/dev_hdd0/home/00000001/savedata"),
					["dev_hdd0", "home", "00000001", "savedata"],
					[],
				).map(folders),
				shared: [],
			};
		case "cemu":
			return {
				roots: [
					...pick(
						P.join(
							h,
							".var/app/info.cemu.Cemu/data/Cemu/mlc01/usr/save/00050000",
						),
						P.join(h, ".local/share/Cemu/mlc01/usr/save/00050000"),
						["portable", "mlc01", "usr", "save", "00050000"],
						[P.join(appData, "Cemu", "mlc01", "usr", "save", "00050000")],
					),
					...(exe && via !== "flatpak"
						? [P.join(exe, "mlc01", "usr", "save", "00050000")]
						: []),
				].map(folders),
				shared: [],
			};
		case "vita3k":
			return {
				roots: pick(
					P.join(h, ".local/share/Vita3K/Vita3K/ux0/user/00/savedata"),
					P.join(h, ".local/share/Vita3K/Vita3K/ux0/user/00/savedata"),
					["ux0", "user", "00", "savedata"],
					[
						P.join(
							appData,
							"Vita3K",
							"Vita3K",
							"ux0",
							"user",
							"00",
							"savedata",
						),
					],
				).map(folders),
				shared: [],
			};
		case "xenia-canary":
			// content/<XUID>/<TitleID>: one save per profile and title. The profile itself is
			// title FFFE07D1, so a host without it has a profile to sign in with. Only the save
			// types are kept: a title's DLC and updates live beside them.
			return {
				roots: pick(
					P.join(h, ".local/share/Xenia/content"),
					P.join(h, ".local/share/Xenia/content"),
					["content"],
					[P.join(docs, "Xenia", "content")],
				).map(
					(dir): SaveRoot => ({
						...folders(dir),
						depth: 2,
						keep: /^(00000001|Headers\/00000001|00010000)\//,
					}),
				),
				shared: [],
			};
		case "eden":
			return {
				roots: edenRoots(
					pick(
						P.join(h, ".var/app/dev.eden_emu.eden/data/eden"),
						P.join(h, ".local/share/eden"),
						["user"],
						[P.join(appData, "eden")],
					),
					env.readFile ?? realRead,
					P.join,
				),
				shared: [],
				adopt: true,
			};
		case "ryujinx":
			return {
				roots: ryujinxRoots(
					pick(
						P.join(
							h,
							`.var/app/${det?.appId ?? "io.github.ryubing.Ryujinx"}/config/Ryujinx`,
						),
						P.join(h, ".config/Ryujinx"),
						["portable"],
						[P.join(appData, "Ryujinx")],
					),
					env.readFile ?? realRead,
					P.join,
				),
				shared: [],
				adopt: true,
			};
		default:
			return undefined;
	}
};

/** Size and mtime of every file under the roots, keyed `<root index>:<rel>`. */
export type Snapshot = ReadonlyMap<string, { size: number; mtimeMs: number }>;

export interface Walk {
	/** Every file under `dir`, as `/`-separated paths relative to it; `[]` when it is not there. */
	list(dir: string): { rel: string; size: number; mtimeMs: number }[];
}

export const realWalk: Walk = {
	list(dir) {
		const out: { rel: string; size: number; mtimeMs: number }[] = [];
		const visit = (d: string, prefix: string) => {
			let entries: fs.Dirent[];
			try {
				entries = fs.readdirSync(d, { withFileTypes: true });
			} catch {
				return;
			}
			for (const e of entries) {
				const rel = prefix ? `${prefix}/${e.name}` : e.name;
				if (e.isDirectory()) visit(path.join(d, e.name), rel);
				else if (e.isFile()) {
					try {
						const st = fs.statSync(path.join(d, e.name));
						out.push({ rel, size: st.size, mtimeMs: st.mtimeMs });
					} catch {
						// Gone between the listing and the stat: not a save.
					}
				}
			}
		};
		visit(dir, "");
		return out;
	},
};

export const snapshot = (spec: SaveSpec, walk: Walk): Snapshot => {
	const out = new Map<string, { size: number; mtimeMs: number }>();
	spec.roots.forEach((root, i) => {
		for (const f of walk.list(root.dir)) {
			out.set(`${i}:${f.rel}`, { size: f.size, mtimeMs: f.mtimeMs });
		}
	});
	return out;
};

/** A save a session changed: one file, or one folder packed as a tar on the way up. */
export interface SaveUnit {
	readonly root: SaveRoot;
	/** The file, or the top-level folder, relative to the root. */
	readonly rel: string;
	readonly kind: "file" | "folder";
	/** The name RomM stores it under. */
	readonly fileName: string;
}

/** Never a save: what an emulator writes beside its saves that is not one. */
const NOISE = /\.(png|jpg|log|tmp|bak|part)$/i;

/** `USA/Card A/x.gci` → `USA__Card A__x.gci`: a path RomM's flat file name can carry. */
export const fileNameOf = (rel: string, kind: "file" | "folder"): string =>
	kind === "folder"
		? `${rel.replaceAll("/", "__")}.tar`
		: rel.replaceAll("/", "__");

/** The inverse of {@link fileNameOf}. */
export const relOf = (
	fileName: string,
): { rel: string; kind: "file" | "folder" } =>
	fileName.endsWith(".tar")
		? { rel: fileName.slice(0, -4).replaceAll("__", "/"), kind: "folder" }
		: { rel: fileName.replaceAll("__", "/"), kind: "file" };

/**
 * The roots a server file may live under, with its path inside each. A name that starts with
 * a root's `under` belongs to those roots alone; any other belongs to the roots without one.
 */
export const homesOf = (
	spec: SaveSpec,
	fileName: string,
	all: ReadonlyArray<string> = [],
): { root: SaveRoot; rel: string; kind: "file" | "folder" }[] => {
	const { rel, kind } = relOf(fileName);
	const shaped = spec.roots.filter(
		(r) => r.shape === (kind === "folder" ? "folders" : "files"),
	);
	const led = shaped.filter((r) => r.under && rel.startsWith(`${r.under}/`));
	const roots = led.length > 0 ? led : shaped.filter((r) => !r.under);
	return roots
		.map((root) => ({
			root,
			rel: root.naming
				? root.naming.relOf(
						fileName.replace(/\.tar$/, ""),
						all.map((n) => n.replace(/\.tar$/, "")),
					)
				: root.under
					? rel.slice(root.under.length + 1)
					: rel,
			kind,
		}))
		.filter(
			(h): h is { root: SaveRoot; rel: string; kind: "file" | "folder" } => {
				if (h.rel === undefined) return false;
				const parts = h.rel.split("/");
				return (
					(kind === "file" || !h.root.depth || parts.length === h.root.depth) &&
					parts.every((x) => x && x !== "." && x !== "..")
				);
			},
		);
};

/**
 * The units that differ between two snapshots (new or changed; a deletion is not synced), shared
 * files left out. A folder root reports each changed top-level folder once.
 */
export const changedUnits = (
	spec: SaveSpec,
	before: Snapshot,
	after: Snapshot,
): { units: SaveUnit[]; sharedTouched: string[] } => {
	const units = new Map<string, SaveUnit>();
	const sharedTouched: string[] = [];
	for (const [key, stamp] of after) {
		const was = before.get(key);
		if (was && was.size === stamp.size && was.mtimeMs === stamp.mtimeMs)
			continue;
		const sep = key.indexOf(":");
		const root = spec.roots[Number(key.slice(0, sep))];
		const rel = key.slice(sep + 1);
		if (!root || NOISE.test(rel)) continue;
		if (spec.shared.some((re) => re.test(rel))) {
			sharedTouched.push(rel);
			continue;
		}
		if (root.shape === "folders") {
			const parts = rel.split("/");
			const depth = root.depth ?? 1;
			if (parts.length <= depth) continue; // a loose file in a folder root is not a save
			if (root.keep && !root.keep.test(parts.slice(depth).join("/"))) continue;
			const top = parts.slice(0, depth).join("/");
			const named = root.naming?.nameOf(top);
			if (root.naming && !named) continue;
			units.set(`${root.dir}:${top}`, {
				root,
				rel: top,
				kind: "folder",
				fileName: named
					? `${named}.tar`
					: fileNameOf(root.under ? `${root.under}/${top}` : top, "folder"),
			});
		} else {
			units.set(`${root.dir}:${rel}`, {
				root,
				rel,
				kind: "file",
				fileName: fileNameOf(rel, "file"),
			});
		}
	}
	return { units: [...units.values()], sharedTouched };
};

/**
 * A save's content hash the way RomM computes it (`content_hash`): MD5 of the bytes. Not a
 * security hash; it only has to agree with the server's so the three-way sync can compare.
 */
export const contentHash = (bytes: Uint8Array): string =>
	crypto.createHash("md5").update(bytes).digest("hex");

// ── A minimal ustar writer and reader: a save folder is a few files, so this stays small. ──

const BLOCK = 512;
const octal = (n: number, len: number): string =>
	`${n.toString(8).padStart(len - 1, "0")}\0`;

const header = (name: string, size: number, mtime: number): Uint8Array => {
	const h = new Uint8Array(BLOCK);
	const enc = new TextEncoder();
	const put = (at: number, s: string, max: number) =>
		h.set(enc.encode(s).slice(0, max), at);
	let prefix = "";
	let base = name;
	if (enc.encode(name).length > 100) {
		const cut = name.lastIndexOf("/", 154);
		prefix = name.slice(0, cut);
		base = name.slice(cut + 1);
	}
	put(0, base, 100);
	put(100, octal(0o644, 8), 8);
	put(108, octal(0, 8), 8);
	put(116, octal(0, 8), 8);
	put(124, octal(size, 12), 12);
	put(136, octal(Math.floor(mtime / 1000), 12), 12);
	put(148, "        ", 8);
	put(156, "0", 1);
	put(257, "ustar\0", 6);
	put(263, "00", 2);
	put(345, prefix, 155);
	const sum = h.reduce((a, b) => a + b, 0);
	put(148, `${sum.toString(8).padStart(6, "0")}\0 `, 8);
	return h;
};

/** `dir` and everything under it (or the `keep` paths), as a tar with `/`-separated paths relative to `dir`. */
export const tarFolder = (
	dir: string,
	walk: Walk = realWalk,
	keep?: RegExp,
): Uint8Array => {
	const parts: Uint8Array[] = [];
	for (const f of walk
		.list(dir)
		.filter((f) => !keep || keep.test(f.rel))
		.sort((a, b) => a.rel.localeCompare(b.rel))) {
		const bytes = fs.readFileSync(path.join(dir, f.rel));
		parts.push(header(f.rel, bytes.length, f.mtimeMs), bytes);
		const pad = (BLOCK - (bytes.length % BLOCK)) % BLOCK;
		if (pad) parts.push(new Uint8Array(pad));
	}
	parts.push(new Uint8Array(BLOCK * 2));
	const total = parts.reduce((n, p) => n + p.length, 0);
	const out = new Uint8Array(total);
	let at = 0;
	for (const p of parts) {
		out.set(p, at);
		at += p.length;
	}
	return out;
};

/** Writes a tar from {@link tarFolder} (or any plain ustar of regular files) under `dir`. */
export const untar = (bytes: Uint8Array, dir: string): string[] => {
	const dec = new TextDecoder();
	const text = (at: number, len: number) =>
		dec.decode(bytes.subarray(at, at + len)).replace(/\0.*$/s, "");
	const written: string[] = [];
	let at = 0;
	while (at + BLOCK <= bytes.length) {
		const name = text(at, 100);
		if (!name) break;
		const prefix = text(at + 345, 155);
		const size = Number.parseInt(text(at + 124, 12).trim() || "0", 8);
		const type = text(at + 156, 1);
		const full = prefix ? `${prefix}/${name}` : name;
		at += BLOCK;
		if (type === "0" || type === "") {
			const parts = full.split("/").filter((p) => p && p !== ".");
			if (parts.length === 0 || parts.includes("..") || full.startsWith("/")) {
				throw new Error(`tar entry ${full} escapes the folder`);
			}
			const dest = path.join(dir, ...parts);
			fs.mkdirSync(path.dirname(dest), { recursive: true });
			fs.writeFileSync(dest, bytes.subarray(at, at + size));
			written.push(parts.join("/"));
		}
		at += size + ((BLOCK - (size % BLOCK)) % BLOCK);
	}
	return written;
};

// ── The three-way call. ──

/** What the last sync agreed on for one unit. */
export interface Anchor {
	readonly hash: string;
	readonly remoteId: number;
}

/**
 * Before a launch: does the server's copy replace the local one? `pull` when the local side is
 * unchanged since the anchor (or absent) and the server moved; `conflict` when both moved;
 * `nothing` otherwise. A server row without a hash counts as moved unless it is the anchor row.
 */
export const decidePull = (p: {
	local?: string;
	remote?: { hash?: string | null; id: number };
	anchor?: Anchor;
	/** A local copy this host never synced gives way to the server's. */
	adopt?: boolean;
}): "pull" | "conflict" | "nothing" => {
	const { local, remote, anchor } = p;
	if (!remote) return "nothing";
	if (local === undefined) return "pull";
	if (remote.hash && remote.hash === local) return "nothing";
	if (!anchor && p.adopt) return "pull";
	const remoteMoved = anchor
		? remote.id !== anchor.remoteId ||
			(remote.hash ? remote.hash !== anchor.hash : false)
		: true;
	if (!remoteMoved) return "nothing";
	const localMoved = anchor ? local !== anchor.hash : true;
	return localMoved ? "conflict" : "pull";
};

/**
 * After a session, for a unit the session changed: `push` when the server still holds the
 * anchor (or nothing), `conflict` when it moved too.
 */
export const decidePush = (p: {
	local: string;
	remote?: { hash?: string | null; id: number };
	anchor?: Anchor;
}): "push" | "conflict" | "nothing" => {
	const { local, remote, anchor } = p;
	if (!remote) return "push";
	if (remote.hash && remote.hash === local) return "nothing";
	if (!anchor) return remote.hash ? "conflict" : "conflict";
	const remoteMoved =
		remote.id !== anchor.remoteId ||
		(remote.hash ? remote.hash !== anchor.hash : false);
	return remoteMoved ? "conflict" : "push";
};
