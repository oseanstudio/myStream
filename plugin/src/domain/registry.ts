// What the host's emulator registry means to a library: the platforms a file or a source's word
// names, and the emulator each one plays on here. The facts come from the host (hermir's
// catalog); this module only turns them into the shape the scanner and the reconcile use.
import type {
	Platform,
	RegistryEmulator,
	RegistryPayload,
	RegistryPlatform,
} from "@rom-manager/contract";

/** Platform ids ROM Manager used before it took hermir's: config and ids written then use them. */
export const LEGACY_IDS: Readonly<Record<string, string>> = {
	ngc: "gamecube",
	psx: "ps1",
	dc: "dreamcast",
	tg16: "pcengine",
	psvita: "vita",
};

/** The old id → hermir's. */
export const MIGRATED_IDS: Readonly<Record<string, string>> =
	Object.fromEntries(
		Object.entries(LEGACY_IDS).map(([now, was]) => [was, now]),
	);

export interface Registry {
	/** By id, each with the emulator it launches with here by default. */
	readonly platforms: ReadonlyMap<string, Platform>;
	readonly emulators: ReadonlyMap<string, RegistryEmulator>;
	/** The platform a word names: an id, a RomM slug, an ES-DE folder, a libretro name. */
	readonly find: (name: string) => Platform | undefined;
	/** A platform's emulators, most preferred first. */
	readonly ranked: (platform: string) => ReadonlyArray<string>;
}

/** The id an `external_id` spells a platform with: the old one where there was one. */
export const idSpelling = (platform: string): string =>
	LEGACY_IDS[platform] ?? platform;

const toPlatform = (
	p: RegistryPlatform,
	emulator: string,
	core: string | undefined,
): Platform => ({
	id: p.id,
	name: p.name,
	...(p.short_name ? { shortName: p.short_name } : {}),
	extensions: [...p.extensions],
	...(p.aliases?.libretro ? { libretroSystem: p.aliases.libretro } : {}),
	defaultLaunch: { emulator, ...(core ? { core } : {}) },
	...(p.disc ? { disc: true } : {}),
	...(p.folder
		? {
				folder: {
					markers: [...p.folder.markers],
					...(p.folder.launch ? { launch: p.folder.launch } : {}),
					...(p.folder.max_depth !== undefined
						? { maxDepth: p.folder.max_depth }
						: {}),
					...(p.folder.min_depth !== undefined
						? { minDepth: p.folder.min_depth }
						: {}),
				},
			}
		: {}),
});

/**
 * The registry as this host has it. A platform's default is its most preferred emulator with a
 * copy here (`present`), else the most preferred one this host can install, else the first.
 * `overrides` are the operator's own platform definitions, by id.
 */
export const makeRegistry = (
	raw: RegistryPayload,
	present: ReadonlyArray<string> = [],
	overrides: ReadonlyArray<Platform> = [],
): Registry => {
	const emulators = new Map(raw.emulators.map((e) => [e.id, e]));
	const have = new Set(present);
	const ranks = new Map(raw.platforms.map((p) => [p.id, p.emulators]));
	const platforms = new Map<string, Platform>();
	for (const p of raw.platforms) {
		const choice =
			p.emulators.find((e) => have.has(e)) ??
			p.emulators.find((e) => emulators.get(e)?.offered) ??
			p.emulators[0] ??
			"";
		const core = emulators.get(choice)?.cores?.[p.id];
		platforms.set(p.id, toPlatform(p, choice, core));
	}
	for (const o of overrides) platforms.set(MIGRATED_IDS[o.id] ?? o.id, o);
	const words = new Map<string, string>();
	for (const p of raw.platforms) {
		for (const w of [
			p.id,
			...Object.values(p.aliases ?? {}),
			...(p.also ?? []),
		]) {
			words.set(w.toLowerCase(), p.id);
		}
	}
	for (const [was, now] of Object.entries(MIGRATED_IDS)) words.set(was, now);
	for (const o of overrides) words.set(o.id.toLowerCase(), o.id);
	return {
		platforms,
		emulators,
		find: (name) => {
			const id = words.get(name.trim().toLowerCase());
			return id ? platforms.get(id) : undefined;
		},
		ranked: (platform) => ranks.get(platform) ?? [],
	};
};
