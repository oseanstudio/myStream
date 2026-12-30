// A RomM title this host already has on disk: the same system, and the file or folder RomM names
// is the first thing under one of the local roots, or the game's own file or folder deeper down
// (a platform folder whose games sit in a subfolder, `wiiu/roms/Base Games/<game>`). Such a title
// plays from disk and is listed once; only its saves and firmware follow the RomM identity.
// Where the server lists a game once, any version of it on disk stands for the game.
import type { Registry } from "../registry.js";
import type { RomCandidate } from "../scanner.js";
import { platformOfRom } from "./candidates.js";
import type { Rom } from "./client.js";

const segments = (c: RomCandidate): string[] => c.relPath.split("/");
const top = (c: RomCandidate): string => segments(c)[0] ?? c.relPath;
const own = (c: RomCandidate): string => segments(c).at(-1) ?? c.relPath;

/** Finds a local title by its system and name, `spell` applied to the local names. */
const finder = (
	local: ReadonlyArray<RomCandidate>,
	spell: (name: string) => string = (name) => name,
) => {
	const byTop = new Map<string, RomCandidate>();
	const byOwn = new Map<string, RomCandidate>();
	for (const c of local) {
		if (c.remote) continue;
		const t = `${c.platform}\n${spell(top(c))}`;
		if (!byTop.has(t)) byTop.set(t, c);
		const o = `${c.platform}\n${spell(own(c))}`;
		if (!byOwn.has(o)) byOwn.set(o, c);
	}
	return (platform: string, name: string) =>
		byTop.get(`${platform}\n${name}`) ?? byOwn.get(`${platform}\n${name}`);
};

/** RomM rom id → the local title that is its copy. The first local match wins. */
export const localCopies = (
	roms: ReadonlyArray<Rom>,
	local: ReadonlyArray<RomCandidate>,
	registry: Registry,
): Map<number, RomCandidate> => {
	const find = finder(local);
	const out = new Map<number, RomCandidate>();
	for (const rom of roms) {
		const platform = platformOfRom(registry, rom)?.id;
		const hit = platform ? find(platform, rom.fs_name) : undefined;
		if (hit) out.set(rom.id, hit);
	}
	return out;
};

/** The versions of `rom` the server grouped under it: its siblings without an entry in `listed`. */
export const versionsOf = (rom: Rom, listed: ReadonlySet<number>) =>
	(rom.sibling_roms ?? []).filter((s) => !listed.has(s.id));

/** A file's name without its extension, cut where RomM cuts it. */
const noExt = (name: string): string => name.replace(/\.(([a-z]+\.)*\w+)$/, "");

/** What this host's own titles are on a server. */
export interface Links {
	/** Local title → the RomM title it is a copy of. */
	readonly of: Map<RomCandidate, { romId: number; extra: boolean }>;
	/** The listed RomM titles whose game is here, as that version or another. */
	readonly here: Set<number>;
}

/**
 * Every local title that is a copy of a listed ROM or, with `grouped`, of a version RomM left out
 * of its list. A version keeps its own RomM id, so its saves go on syncing. It is `extra` when
 * another title already stands for the game.
 */
export const linksOf = (
	roms: ReadonlyArray<Rom>,
	local: ReadonlyArray<RomCandidate>,
	registry: Registry,
	grouped: boolean,
): Links => {
	const copies = localCopies(roms, local, registry);
	const of: Links["of"] = new Map();
	const here = new Set(copies.keys());
	for (const [romId, c] of copies) {
		if (!of.has(c)) of.set(c, { romId, extra: false });
	}
	if (!grouped) return { of, here };
	const listed = new Set(roms.map((x) => x.id));
	const find = finder(local, noExt);
	for (const rom of roms) {
		const platform = platformOfRom(registry, rom)?.id;
		if (!platform) continue;
		for (const v of versionsOf(rom, listed)) {
			const hit = v.fs_name_no_ext
				? find(platform, v.fs_name_no_ext)
				: undefined;
			if (!hit || of.has(hit)) continue;
			of.set(hit, { romId: v.id, extra: here.has(rom.id) });
			here.add(rom.id);
		}
	}
	return { of, here };
};
