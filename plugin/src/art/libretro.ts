// The keyless fallback art provider: libretro-thumbnails (design §7) — HTTPS, redirect-free,
// CDN-backed, no API key. Box art only (portrait); hero/logo/header are SteamGridDB-only. Thumbnail
// files are named after the No-Intro name with a documented character-substitution set; we walk a
// fallback ladder (exact → region-swap → bare title) and verify each candidate with one probe.

import type { Artwork } from "@punktfunk/plugin-kit/wire";
import type { Platform } from "../domain/platforms.js";
import type { ParsedTitle } from "../domain/titles.js";
import type { ArtIdentity, ArtProvider } from "./provider.js";

const BASE = "https://thumbnails.libretro.com";

/**
 * libretro's filename character substitutions: ampersand, asterisk, slash, colon, backtick, angle
 * brackets, question mark, backslash, pipe and double-quote all become `_` (the rest of the name,
 * including spaces and parentheses, is kept verbatim and URL-encoded per path segment).
 */
export const sanitizeName = (name: string): string =>
	name.replace(/[&*/:`<>?\\|"]/g, "_").trim();

/** Build the Named_Boxarts URL for a system + already-sanitized name. */
export const buildUrl = (system: string, sanitizedName: string): string =>
	`${BASE}/${encodeURIComponent(system)}/Named_Boxarts/${encodeURIComponent(sanitizedName)}.png`;

/** Common single-region fallbacks tried when the exact-name probe misses. */
const REGION_FALLBACKS = ["USA", "World", "Europe", "Japan"];

/**
 * Ordered candidate names for a title (design §7 ladder), de-duplicated:
 *   1. the exact No-Intro name (with all tags),
 *   2. `<base> (<its own region>)` — drops revision/flag tags but keeps region,
 *   3. `<base> (USA|World|Europe|Japan)` — region-relaxed,
 *   4. the bare base title.
 */
export const candidateNames = (parsed: ParsedTitle): string[] => {
	const names: string[] = [parsed.noIntroName];
	const base = parsed.displayTitle;
	if (parsed.region) names.push(`${base} (${parsed.region})`);
	for (const r of REGION_FALLBACKS) names.push(`${base} (${r})`);
	names.push(base);
	return [...new Set(names.map((n) => n.trim()).filter(Boolean))];
};

/** Probe a URL for existence. Returns true on a 2xx. Injected in tests; the default uses HEAD. */
export type ArtProbe = (url: string) => Promise<boolean>;

export const defaultProbe: ArtProbe = async (url) => {
	try {
		const res = await fetch(url, { method: "HEAD", redirect: "manual" });
		return res.status >= 200 && res.status < 300;
	} catch {
		return false;
	}
};

/** Resolve a portrait URL for a title, or `null` if no candidate exists (walks the candidate ladder). */
export const resolveLibretroUrl = async (
	system: string,
	parsed: ParsedTitle,
	probe: ArtProbe = defaultProbe,
): Promise<string | null> => {
	for (const name of candidateNames(parsed)) {
		const url = buildUrl(system, sanitizeName(name));
		if (await probe(url)) return url;
	}
	return null;
};

/** The libretro-thumbnails provider (portrait only; needs a platform with a mapped libretro system). */
export class LibretroProvider implements ArtProvider {
	readonly id = "libretro";
	readonly matcherVersion = 1;
	constructor(private readonly probe: ArtProbe = defaultProbe) {}

	async resolve(
		platform: Platform,
		parsed: ParsedTitle,
		identity?: ArtIdentity,
	): Promise<Artwork | null> {
		if (!platform.libretroSystem) return null;
		// No searchable catalog here — thumbnails are a filename convention — so a pinned `gameId`
		// means nothing and only the title override is actionable. Overriding the title replaces the
		// whole ladder: the operator has told us the name, so relaxing it back toward the filename
		// would just re-introduce the mismatch they were correcting.
		const target: ParsedTitle = identity?.title
			? {
					...parsed,
					displayTitle: identity.title,
					noIntroName: identity.title,
				}
			: parsed;
		const portrait = await resolveLibretroUrl(
			platform.libretroSystem,
			target,
			this.probe,
		);
		return portrait ? { portrait } : null;
	}
}
