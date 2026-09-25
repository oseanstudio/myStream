// The No-Intro name a ROM file carries (`Chrono Trigger (USA) (Rev 1)`), split into the parts the
// thumbnail and metadata ladders need: the base title and the first region. The same rules the ROM
// Manager uses, so both sides agree on a name.

/** A parenthetical is a region tag when every comma-separated part is one of these. */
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

export interface NoIntroName {
	/** The name as given, tags included: the libretro key. */
	readonly full: string;
	/** Before the first tag, article moved to the front: `The Legend of Zelda`. */
	readonly base: string;
	/** The first region tag, if any. */
	readonly region?: string;
}

const isRegionTag = (token: string): boolean =>
	token
		.split(",")
		.map((p) => p.trim().toLowerCase())
		.every((p) => REGIONS.has(p));

/** "Legend of Zelda, The" → "The Legend of Zelda". */
const normalizeArticle = (title: string): string => {
	const m = /^(.*),\s+(The|A|An|Le|La|Les|Der|Die|Das|El|Los)$/i.exec(title);
	return m?.[1] && m[2] ? `${m[2]} ${m[1]}` : title;
};

export const parseNoIntro = (name: string): NoIntroName => {
	const full = name.trim();
	const open = full.search(/\s*[([]/);
	const raw = (open >= 0 ? full.slice(0, open) : full)
		.replace(/_/g, " ")
		.replace(/\s+/g, " ")
		.trim();
	let region: string | undefined;
	for (const m of full.matchAll(/[([]([^)\]]*)[)\]]/g)) {
		const tag = m[1]?.trim();
		if (tag && isRegionTag(tag)) {
			region = tag.split(",")[0]?.trim();
			break;
		}
	}
	return {
		full,
		base: normalizeArticle(raw) || full,
		...(region ? { region } : {}),
	};
};

/**
 * `ids.libretro` is `<libretro system>/<No-Intro name>`. The system never holds a `/`; a name may,
 * so only the first one splits.
 */
export const splitLibretroId = (
	id: string,
): { system: string; name: NoIntroName } | undefined => {
	const cut = id.indexOf("/");
	if (cut <= 0 || cut === id.length - 1) return undefined;
	return { system: id.slice(0, cut), name: parseNoIntro(id.slice(cut + 1)) };
};
