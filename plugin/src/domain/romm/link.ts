// A RomM title this host already has on disk: the same system, and the file or folder RomM names
// is the first thing under one of the local roots, or the game's own file or folder deeper down
// (a platform folder whose games sit in a subfolder, `wiiu/roms/Base Games/<game>`). Such a title
// plays from disk and is listed once; only its saves and firmware follow the RomM identity.
import type { Registry } from "../registry.js";
import type { RomCandidate } from "../scanner.js";
import type { Rom } from "./client.js";

const segments = (c: RomCandidate): string[] => c.relPath.split("/");
const top = (c: RomCandidate): string => segments(c)[0] ?? c.relPath;
const own = (c: RomCandidate): string => segments(c).at(-1) ?? c.relPath;

/** RomM rom id → the local title that is its copy. The first local match wins. */
export const localCopies = (
	roms: ReadonlyArray<Rom>,
	local: ReadonlyArray<RomCandidate>,
	registry: Registry,
): Map<number, RomCandidate> => {
	const byTop = new Map<string, RomCandidate>();
	const byOwn = new Map<string, RomCandidate>();
	for (const c of local) {
		if (c.remote) continue;
		const t = `${c.platform}\n${top(c)}`;
		if (!byTop.has(t)) byTop.set(t, c);
		const o = `${c.platform}\n${own(c)}`;
		if (!byOwn.has(o)) byOwn.set(o, c);
	}
	const out = new Map<number, RomCandidate>();
	for (const rom of roms) {
		const platform = (
			registry.find(rom.platform_slug) ?? registry.find(rom.platform_fs_slug)
		)?.id;
		if (!platform) continue;
		const key = `${platform}\n${rom.fs_name}`;
		const hit = byTop.get(key) ?? byOwn.get(key);
		if (hit) out.set(rom.id, hit);
	}
	return out;
};
