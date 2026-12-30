// A RomM server's library on this host: the folder its platform folders are in, on a local
// drive or a mounted share. Each platform folder there is scanned, so a title RomM lists plays
// from where it already is instead of downloading. The folder adds no titles of its own: what
// RomM does not list there (an update, a DLC folder) is left out.
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import type { Config, RomRoot } from "@rom-manager/contract";
import type { Registry } from "../registry.js";
import type { RomCandidate } from "../scanner.js";
import { platformOfSlug } from "./candidates.js";

/**
 * Local titles, less those a RomM server's library folder holds that no RomM title links to: what
 * the server does not list there (an update, a DLC folder) is no game. A game's further versions
 * there stay out too: that folder holds them all, and the server lists the game once.
 */
export const listedOnly = (
	local: ReadonlyArray<RomCandidate>,
	fromLibrary: ReadonlyArray<RomRoot & { listed?: boolean }>,
): RomCandidate[] => {
	const dirs = new Set(fromLibrary.filter((r) => r.listed).map((r) => r.dir));
	return local.filter(
		(c) => !dirs.has(c.rootDir) || (c.linked && !c.linked.extra),
	);
};

/**
 * Where ROM libraries usually sit under a home: a plain `ROMs`, EmuDeck, RetroDECK, RetroPie.
 * Windows and macOS fold case, so they get one spelling: `ROMs` and `roms` would be one folder
 * scanned twice, and the host refuses a library that lists a game twice.
 */
export const commonLibraries = (
	home: string,
	foldsCase = process.platform === "win32" || process.platform === "darwin",
): string[] =>
	(foldsCase
		? ["ROMs", "Emulation/roms"]
		: ["ROMs", "roms", "Emulation/roms", "retrodeck/roms", "RetroPie/roms"]
	).map((rel) => path.join(home, rel));

/**
 * `config` with the common library folders when the operator named no root, so a first scan finds
 * an existing library unasked. Inside the sandbox each is requested; the host refuses one that does
 * not exist.
 */
export const withCommonLibraries = <C extends Pick<Config, "roots">>(
	config: C,
	home = os.homedir(),
): C =>
	config.roots.length > 0
		? config
		: { ...config, roots: commonLibraries(home).map((dir) => ({ dir })) };

/** The library folders: roots with no platform of their own, and the RomM servers' folders. */
export const libraryFolders = (
	config: Pick<Config, "sources" | "roots">,
): string[] => [
	...new Set(
		[
			...config.roots.filter((r) => !r.platform).map((r) => r.dir),
			...config.sources
				.filter((s) => s.enabled)
				.map((s) => s.libraryFolder ?? ""),
		]
			.map((dir) => dir.trim())
			.filter((dir) => dir !== ""),
	),
];

/** Roots that name their platform: a folder of one system's games. */
export const systemRoots = (config: Pick<Config, "roots">) =>
	config.roots.flatMap((r) =>
		r.platform ? [{ ...r, platform: r.platform }] : [],
	);

/** Compared resolved: a root typed under `/home` and a library under `/var/home` can be one folder. */
export const inside = (child: string, parent: string): boolean => {
	const rel = path.relative(real(parent), real(child));
	return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
};

const real = (p: string): string => {
	try {
		return fs.realpathSync(p);
	} catch {
		return p;
	}
};

/**
 * One root per platform folder under each library folder. `platformOf` names the platform of a
 * RomM platform folder (`gc`, `psx`); a folder it does not know is skipped. A folder that holds a
 * configured root, or sits inside one, is left to that root.
 */
export const libraryRoots = (
	config: Pick<Config, "sources" | "roots">,
	subfolders: (dir: string) => ReadonlyArray<string>,
	platformOf: (folder: string) => string | undefined,
): (RomRoot & { platform: string; listed?: boolean })[] => {
	const out: (RomRoot & { platform: string; listed?: boolean })[] = [];
	const own = systemRoots(config);
	const plain = new Set(
		config.roots.filter((r) => !r.platform).map((r) => r.dir.trim()),
	);
	for (const library of libraryFolders(config)) {
		for (const name of subfolders(library)) {
			if (name.toLowerCase() === "bios") continue;
			const platform = platformOf(name);
			if (!platform) continue;
			const dir = path.join(library, name);
			const taken = own.some((r) => inside(r.dir, dir) || inside(dir, r.dir));
			if (!taken) {
				out.push({
					dir,
					platform,
					...(plain.has(library) ? {} : { listed: true }),
				});
			}
		}
	}
	return out;
};

/**
 * A platform folder's platform: by the slug RomM gave it when a server's list is at hand
 * (`gc` is RomM's `ngc`), else by the folder name in any vocabulary the registry knows.
 */
export const platformOfFolder =
	(
		registry: Registry,
		known: ReadonlyArray<{ slug: string; folder: string }>,
	) =>
	(folder: string): string | undefined => {
		const hit = known.find((k) => k.folder === folder);
		return (
			(hit ? platformOfSlug(registry, hit.slug, hit.folder) : undefined) ??
			registry.find(folder)
		)?.id;
	};
