// The folders the operator named, read through the host's answer for each: the plugin's own disk
// for a local folder, the host's file service for a network one (a share on a Windows host). A
// root that can't be read keeps the titles it listed last; a refused or denied one lists none.
import * as fs from "node:fs";
import * as fsp from "node:fs/promises";
import * as path from "node:path";
import { pipeline } from "node:stream/promises";
import type { FolderError, FolderFs } from "@punktfunk/plugin-kit";
import type { Config, RomRoot } from "@rom-manager/contract";
import { Effect } from "effect";
import type { Registry } from "../domain/registry.js";
import {
	libraryFolders,
	libraryRoots,
	systemRoots,
} from "../domain/romm/library.js";
import {
	listedScanFs,
	type RomCandidate,
	readsText,
	realScanFs,
	type ScanFs,
	scanRoot,
} from "../domain/scanner.js";

/** Why a folder lists what it listed last: nobody signed in, the share silent, the disk refused. */
export type Unread = "signed_out" | "offline" | "unreadable";

export type Root = RomRoot & { platform: string; listed?: boolean };

/** `child` is `parent` or lies below it, compared as written. */
export const under = (child: string, parent: string): boolean => {
	const rel = path.relative(parent, child);
	return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
};

/** The value of the deepest folder in `byFolder` that holds `p`. */
export const holderOf = <V>(
	byFolder: ReadonlyMap<string, V>,
	p: string,
): V | undefined => {
	let best: [string, V] | undefined;
	for (const entry of byFolder) {
		if (under(p, entry[0]) && (!best || entry[0].length > best[0].length))
			best = entry;
	}
	return best?.[1];
};

export interface ScanDeps {
	readonly folderOf: (dir: string) => FolderFs;
	/** The host's answer for the named folder holding `dir`, when it was asked. */
	readonly outcomeOf: (dir: string) => string | undefined;
	/** A platform folder's platform, under a library folder. */
	readonly platformOf: (folder: string) => string | undefined;
	/** Each root's titles from the last scan. */
	readonly last: Readonly<Record<string, ReadonlyArray<RomCandidate>>>;
	/** Texts read off network folders by path, reused while size and time stay. */
	readonly texts: Map<string, { stamp: string; text: string }>;
}

export interface FolderScan {
	readonly roots: ReadonlyArray<Root>;
	readonly candidates: RomCandidate[];
	/** Each root's titles, for the next scan's `last`. */
	readonly listings: Record<string, RomCandidate[]>;
	/** Folders whose titles are the last scan's, and why. */
	readonly unread: Record<string, Unread>;
	/** What each freshly read root was scanned over. */
	readonly scanFs: ReadonlyMap<string, ScanFs>;
	readonly lines: string[];
}

/** A playlist, a sheet or an `app.xml` is small; anything past this isn't one. */
const MAX_TEXT = 1024 * 1024;

const reasonOf = (e: FolderError): Unread =>
	e._tag === "FolderUnreachable" ? e.reason : "unreadable";

/**
 * Every root of `config` scanned: one listing per network root, its playlists and sheets read,
 * then the same synchronous scanner a local root runs.
 */
export const listFolders = (
	config: Config,
	registry: Registry,
	deps: ScanDeps,
): Effect.Effect<FolderScan> =>
	Effect.gen(function* () {
		const unread: Record<string, Unread> = {};
		const lines: string[] = [];
		const stateOf = (dir: string) => {
			const o = deps.outcomeOf(dir);
			if (o === "denied" || o?.startsWith("refused:")) return "closed";
			if (o === "unreachable") return "signed_out";
			// A pending folder has a notice of its own.
			return o === "pending" ? "quiet" : "open";
		};
		const fail = (dir: string, why: Unread) => {
			if (stateOf(dir) !== "quiet") unread[dir] = why;
		};
		const down = (dir: string) =>
			Object.keys(unread).some((d) => under(dir, d));

		const subfolders = (lib: string): Effect.Effect<string[] | Unread> => {
			const folder = deps.folderOf(lib);
			if (!folder.network) {
				try {
					return Effect.succeed(
						fs
							.readdirSync(lib, { withFileTypes: true })
							.filter((e) => e.isDirectory() && !e.name.startsWith("."))
							.map((e) => e.name),
					);
				} catch {
					return Effect.succeed("unreadable");
				}
			}
			return folder.tree(lib, 1).pipe(
				Effect.map((t) =>
					t.entries
						.filter((e) => e.dir && !e.path.startsWith("."))
						.map((e) => e.path),
				),
				Effect.catch((e) => Effect.succeed(reasonOf(e))),
			);
		};

		const subs = new Map<string, string[]>();
		for (const lib of libraryFolders(config)) {
			const state = stateOf(lib);
			const got: string[] | Unread =
				state === "closed"
					? []
					: state === "signed_out"
						? state
						: yield* subfolders(lib);
			if (typeof got !== "string") {
				subs.set(lib, got);
				continue;
			}
			fail(lib, got);
			// The platform folders it held last time, so each keeps its titles.
			subs.set(
				lib,
				Object.keys(deps.last)
					.filter((k) => path.relative(lib, path.dirname(k)) === "")
					.map((k) => path.basename(k)),
			);
		}
		const roots: Root[] = [
			...systemRoots(config),
			...libraryRoots(config, (lib) => subs.get(lib) ?? [], deps.platformOf),
		];

		/** A network root as one listing plus the texts the scanner reads. */
		const listed = (dir: string, platform: Parameters<typeof readsText>[0]) => {
			const folder = deps.folderOf(dir);
			return folder.tree(dir, 32).pipe(
				Effect.flatMap((t) =>
					Effect.gen(function* () {
						if (t.truncated)
							lines.push(`scan: ${dir} lists more files than one look reads`);
						const texts = new Map<string, string>();
						yield* Effect.forEach(
							t.entries.filter(
								(e) =>
									!e.dir && readsText(platform, path.posix.basename(e.path)),
							),
							(e) => {
								const file = path.join(dir, e.path);
								const stamp = `${e.size}@${e.mtimeMs}`;
								const hit = deps.texts.get(file);
								if (hit?.stamp === stamp) {
									texts.set(e.path, hit.text);
									return Effect.void;
								}
								return folder.readText(file, MAX_TEXT).pipe(
									Effect.map((text) => {
										deps.texts.set(file, { stamp, text });
										return texts.set(e.path, text);
									}),
									// A file gone since the listing reads as unreadable, as on disk.
									Effect.catch((e) =>
										e._tag === "FolderUnreachable"
											? Effect.fail(e)
											: Effect.void,
									),
								);
							},
							{ concurrency: 4, discard: true },
						);
						return listedScanFs(dir, t.entries, texts);
					}),
				),
				Effect.catch((e) => Effect.succeed(reasonOf(e))),
			);
		};

		const candidates: RomCandidate[] = [];
		const listings: Record<string, RomCandidate[]> = {};
		const scanFs = new Map<string, ScanFs>();
		for (const root of roots) {
			const platform =
				registry.platforms.get(root.platform) ?? registry.find(root.platform);
			if (!platform) {
				lines.push(
					`scan: ${root.dir} is for "${root.platform}", which no emulator here plays`,
				);
				continue;
			}
			const state = stateOf(root.dir);
			if (state === "closed") continue;
			let got: ScanFs | Unread | undefined;
			if (state === "signed_out") got = state;
			else if (!down(root.dir)) {
				if (deps.folderOf(root.dir).network)
					got = yield* listed(root.dir, platform);
				else {
					try {
						fs.readdirSync(root.dir);
						got = realScanFs;
					} catch {
						got = "unreadable";
					}
				}
			}
			if (got === undefined || typeof got === "string") {
				if (got) fail(root.dir, got);
				const kept = [...(deps.last[root.dir] ?? [])];
				if (kept.length > 0)
					lines.push(
						`scan: ${root.dir} can't be read — listing the ${kept.length} titles it had last time`,
					);
				listings[root.dir] = kept;
				candidates.push(...kept);
				continue;
			}
			scanFs.set(root.dir, got);
			try {
				const found = scanRoot(got, root.dir, platform, [
					...(root.excludes ?? []),
				]);
				listings[root.dir] = found;
				candidates.push(...found);
			} catch (e) {
				lines.push(`scan: ${root.dir}: ${e}`);
			}
		}
		return { roots, candidates, listings, unread, scanFs, lines };
	});

const diskSize = (file: string): number | undefined => {
	try {
		const st = fs.statSync(file);
		return st.isFile() ? st.size : undefined;
	} catch {
		return undefined;
	}
};

/** `src` on `folder` copied to `dest` on the plugin's disk, unless a file of `size` is there. */
export const copyIn = (
	folder: FolderFs,
	src: string,
	size: number,
	dest: string,
): Effect.Effect<void, unknown> =>
	Effect.tryPromise(async () => {
		if (diskSize(dest) === size) return;
		await fsp.mkdir(path.dirname(dest), { recursive: true });
		await pipeline(folder.createReadStream(src), fs.createWriteStream(dest));
	});

/**
 * Files the host can open: one on a network folder is copied under `<stateDir>/net` first, at
 * its own path, so a title folder keeps its shape. A file that doesn't copy is left out.
 */
export const hostReadable = <K extends string>(
	files: Readonly<Partial<Record<K, ReadonlyArray<string>>>>,
	folderOf: (p: string) => FolderFs,
	stateDir: string,
): Effect.Effect<Partial<Record<K, string[]>>> =>
	Effect.gen(function* () {
		const out: Partial<Record<K, string[]>> = {};
		for (const [kind, list] of Object.entries(files) as [
			K,
			ReadonlyArray<string> | undefined,
		][]) {
			const here: string[] = [];
			for (const file of list ?? []) {
				const folder = folderOf(file);
				if (!folder.network) {
					here.push(file);
					continue;
				}
				const dest = path.join(
					stateDir,
					"net",
					file.replace(/^[\\/]+/, "").replace(/:/g, ""),
				);
				const ok = yield* folder.stat(file).pipe(
					Effect.flatMap((st) =>
						st?.kind === "file"
							? copyIn(folder, file, st.size, dest).pipe(Effect.as(true))
							: Effect.succeed(false),
					),
					Effect.orElseSucceed(() => false),
				);
				if (ok) here.push(dest);
			}
			if (here.length > 0) out[kind] = here;
		}
		return out;
	});
