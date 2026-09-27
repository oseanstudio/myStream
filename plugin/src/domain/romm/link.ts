// A RomM title this host already has on disk: the same system, and the file or folder RomM names
// is the first thing under one of the local roots. Such a title plays from disk and is listed
// once; only its saves and firmware follow the RomM identity.
import type { RomCandidate } from "../scanner.js";
import type { Rom } from "./client.js";
import { platformIdForSlug } from "./platforms.js";

const top = (c: RomCandidate): string => c.relPath.split("/")[0] ?? c.relPath;

/** RomM rom id → the local title that is its copy. The first local match wins. */
export const localCopies = (
	roms: ReadonlyArray<Rom>,
	local: ReadonlyArray<RomCandidate>,
): Map<number, RomCandidate> => {
	const byName = new Map<string, RomCandidate>();
	for (const c of local) {
		if (c.remote) continue;
		const key = `${c.platform}\n${top(c)}`;
		if (!byName.has(key)) byName.set(key, c);
	}
	const out = new Map<number, RomCandidate>();
	for (const rom of roms) {
		const platform = platformIdForSlug(rom.platform_slug, rom.platform_fs_slug);
		const hit = platform
			? byName.get(`${platform}\n${rom.fs_name}`)
			: undefined;
		if (hit) out.set(rom.id, hit);
	}
	return out;
};
