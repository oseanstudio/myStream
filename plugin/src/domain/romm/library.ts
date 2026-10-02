// A RomM server's library on this host: the folder its platform folders are in, on a local
// drive or a mounted share. Each platform folder there is scanned, so a title RomM lists plays
// from where it already is instead of downloading. The folder adds no titles of its own: what
// RomM does not list there (an update, a DLC folder) is left out.
import * as fs from "node:fs";
import * as path from "node:path";
import type { Config, RomRoot } from "@rom-manager/contract";
import type { RomCandidate } from "../scanner.js";
import { platformIdForSlug } from "./platforms.js";

/** Local titles, less those a library folder found that no RomM title links to. */
export const listedOnly = (
	local: ReadonlyArray<RomCandidate>,
	fromLibrary: ReadonlyArray<RomRoot>,
): RomCandidate[] => {
	const dirs = new Set(fromLibrary.map((r) => r.dir));
	return local.filter((c) => !dirs.has(c.rootDir) || c.linked !== undefined);
};

/** The library folders the sources name, trimmed and once each. */
export const libraryFolders = (config: Pick<Config, "sources">): string[] => [
	...new Set(
		config.sources
			.filter((s) => s.enabled)
			.map((s) => s.libraryFolder?.trim() ?? "")
			.filter((dir) => dir !== ""),
	),
];

/** Compared resolved: a root typed under `/home` and a library under `/var/home` can be one folder. */
const inside = (child: string, parent: string): boolean => {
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
): RomRoot[] => {
	const out: RomRoot[] = [];
	for (const library of libraryFolders(config)) {
		for (const name of subfolders(library)) {
			const platform = platformOf(name);
			if (!platform) continue;
			const dir = path.join(library, name);
			const taken = config.roots.some(
				(r) => inside(r.dir, dir) || inside(dir, r.dir),
			);
			if (!taken) out.push({ dir, platform });
		}
	}
	return out;
};

/**
 * A RomM platform folder's platform: by the slug RomM gave it when the server's list is at hand
 * (`gc` is RomM's `ngc`), else by the folder name.
 */
export const platformOfFolder =
	(known: ReadonlyArray<{ slug: string; folder: string }>) =>
	(folder: string): string | undefined => {
		const hit = known.find((k) => k.folder === folder);
		return hit
			? platformIdForSlug(hit.slug, hit.folder)
			: platformIdForSlug(folder, folder);
	};
