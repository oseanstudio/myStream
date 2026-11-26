// No-Intro / TOSEC title parsing (design §5, M2). A ROM filename like
// `Chrono Trigger (USA) (Rev 1) [!].sfc` carries a base title plus parenthetical/bracket tags. We
// derive two names from it:
//   - **displayTitle** — the human title for the library grid (`Chrono Trigger`; see `tidyTitle`).
//   - **noIntroName** — the original stem WITH tags, which is exactly how libretro-thumbnails names its
//     box-art files, so the art matcher (design §7) keys on it.
// Region / revision are kept as metadata for the art matcher's fallback ladder and for optional
// per-title region dedupe (default off).

/** Recognised No-Intro region tokens (a parenthetical is a "region tag" iff every comma-part is one). */
const REGIONS = new Set([
	"usa",
	"europe",
	"japan",
	"world",
	"australia",
	"canada",
	"brazil",
	"korea",
	"china",
	"taiwan",
	"hong kong",
	"asia",
	"germany",
	"france",
	"spain",
	"italy",
	"netherlands",
	"sweden",
	"norway",
	"denmark",
	"finland",
	"portugal",
	"russia",
	"uk",
	"greece",
	"poland",
	"scandinavia",
	"latin america",
	"unknown",
]);

export interface ParsedTitle {
	/** Human display title (see `tidyTitle`). */
	displayTitle: string;
	/** The original filename stem (with tags) — the libretro-thumbnails art key. */
	noIntroName: string;
	/** The first recognised region, if any (best for art matching). */
	region?: string;
	/** All recognised regions across the tags. */
	regions: string[];
	/** Revision token (`Rev 1`, `v1.1`), if present. */
	revision?: string;
	/** Every parenthetical/bracket token, verbatim. */
	tags: string[];
}

const REVISION_RE = /^(rev\b.*|v\d.*|beta\b.*|proto\b.*|alpha\b.*)/i;

/** Is a `(...)`/`[...]` token a region tag (each comma-separated part is a known region)? */
const isRegionTag = (token: string): boolean => {
	const parts = token.split(",").map((p) => p.trim().toLowerCase());
	return parts.length > 0 && parts.every((p) => REGIONS.has(p));
};

/** "Legend of Zelda, The" → "The Legend of Zelda"; "Games, The Best of" left alone. */
const normalizeArticle = (title: string): string => {
	const m = /^(.*),\s+(The|A|An|Le|La|Les|Der|Die|Das|El|Los)$/i.exec(title);
	return m?.[1] && m[2] ? `${m[2]} ${m[1]}` : title;
};

/** A licensor's name ahead of the game's own (`Disney-Pixar Cars`): catalogs file it as `Cars`. */
const BRAND_RE =
	/^(?:Disney[-•·/ ]?Pixar|DreamWorks|Nickelodeon|Nick)\s+(?=\S)/i;

const SMALL_WORDS = new Set([
	"a",
	"an",
	"and",
	"at",
	"by",
	"for",
	"in",
	"of",
	"on",
	"or",
	"the",
	"to",
]);
const isLoud = (word: string): boolean => /^[A-Z]{2,}[.!?]*$/.test(word);
const capitalize = (word: string): string =>
	word.charAt(0).toUpperCase() + word.slice(1);

/**
 * "MARIO KART 8" → "Mario Kart 8", the capitals Wii U dumps carry. Only a title in capitals or a run
 * of two capital words changes, so "LEGO Batman" keeps its brand. A word of three letters or fewer
 * stays (NES, HD), and so does a Roman numeral.
 */
const unshout = (title: string): string => {
	const words = title.split(" ");
	const loud = words.map(isLoud);
	const allLoud = !/[a-z]/.test(title);
	return words
		.map((word, i) => {
			if (!loud[i] || !(allLoud || loud[i - 1] || loud[i + 1])) return word;
			const lower = word.toLowerCase();
			const letters = lower.replace(/[^a-z]/g, "");
			if (SMALL_WORDS.has(letters)) return i === 0 ? capitalize(lower) : lower;
			return letters.length <= 3 || /^[ivxlcdm]+$/.test(letters)
				? word
				: capitalize(lower);
		})
		.join(" ");
};

/**
 * The name a person reads: "Disney-Pixar Toy Story 2 - Buzz Lightyear to the Rescue!" →
 * "Toy Story 2: Buzz Lightyear to the Rescue!". No-Intro writes ` - ` where the box has a colon and
 * moves the article behind the title's first part; a trailing `v1.004` is a build, not the name.
 */
const tidyTitle = (base: string): string => {
	const plain = base.replace(BRAND_RE, "").replace(/\s+v\d+(?:\.\d+)+$/i, "");
	const dash = plain.indexOf(" - ");
	const named =
		dash < 0
			? normalizeArticle(plain)
			: `${normalizeArticle(plain.slice(0, dash))}: ${plain.slice(dash + 3)}`;
	return unshout(named);
};

/**
 * Parse a ROM basename (WITHOUT its extension) into a display title + metadata. `stem` is the file
 * name minus extension; for disc sets it is the `.m3u`/`.cue` stem.
 */
export const parseTitle = (stem: string): ParsedTitle => {
	const noIntroName = stem.trim();
	// Collect every ( ) and [ ] token.
	const tags: string[] = [];
	for (const m of noIntroName.matchAll(/[([]([^)\]]*)[)\]]/g)) {
		if (m[1] !== undefined) tags.push(m[1].trim());
	}
	// Base title = everything before the first tag opener.
	const openIdx = noIntroName.search(/\s*[([]/);
	let base = openIdx >= 0 ? noIntroName.slice(0, openIdx) : noIntroName;
	base = tidyTitle(base.replace(/_/g, " ").replace(/\s+/g, " ").trim());

	const regions: string[] = [];
	let revision: string | undefined;
	for (const t of tags) {
		if (isRegionTag(t)) {
			for (const p of t.split(",")) {
				const r = p.trim();
				if (r) regions.push(r);
			}
		} else if (revision === undefined && REVISION_RE.test(t)) {
			revision = t;
		}
	}

	return {
		displayTitle: base || noIntroName,
		noIntroName,
		region: regions[0],
		regions,
		revision,
		tags,
	};
};

/**
 * A dedupe grouping key: the base title lower-cased, ignoring region/revision — titles sharing it are
 * the "same game, different release" for the optional region-dedupe pass (design §5).
 */
export const dedupeKey = (parsed: ParsedTitle): string =>
	parsed.displayTitle.toLowerCase();

/**
 * Pick the best release among duplicates by region priority (best-first list, e.g. `["USA","World",…]`);
 * ties fall back to the shortest No-Intro name (fewest extra tags), then lexicographic for stability.
 */
export const pickBestRelease = <T extends { parsed: ParsedTitle }>(
	candidates: T[],
	regionPriority: ReadonlyArray<string>,
): T => {
	const rank = (c: T): number => {
		const idx = c.parsed.regions
			.map((r) =>
				regionPriority.findIndex((p) => p.toLowerCase() === r.toLowerCase()),
			)
			.filter((i) => i >= 0)
			.sort((a, b) => a - b)[0];
		return idx === undefined ? regionPriority.length + 1 : idx;
	};
	return [...candidates].sort((a, b) => {
		const ra = rank(a);
		const rb = rank(b);
		if (ra !== rb) return ra - rb;
		const la = a.parsed.noIntroName.length;
		const lb = b.parsed.noIntroName.length;
		if (la !== lb) return la - lb;
		return a.parsed.noIntroName.localeCompare(b.parsed.noIntroName);
	})[0] as T;
};
