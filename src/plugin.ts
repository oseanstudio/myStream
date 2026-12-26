// The IGDB source: description, developer, publisher, release year, genres and local player count
// for every game in the library, plus a cover and a hero. It finds a game by the operator's pin, the
// entry's Steam, GOG or Epic id, then a title search that prefers an exact name and the entry's year.
import { AgeRating } from "@punktfunk/plugin-kit";
import {
	defineMetadataPlugin,
	type Found,
	type Image,
	type LibraryEntry,
	type Match,
} from "@punktfunk/plugin-kit/metadata";
import { Effect, Schema } from "effect";
import { type IgdbGame, imageUrl, makeClient, SOURCES } from "./igdb.js";

const text = (title: string, description: string) =>
	Schema.String.annotate({ title, description }).pipe(
		Schema.withDecodingDefaultKey(Effect.succeed(""), {
			encodingStrategy: "omit",
		}),
	);

const Config = Schema.Struct({
	clientId: text(
		"Client ID",
		"From dev.twitch.tv/console: register an application, category Application Integration.",
	),
	clientSecret: text(
		"Client secret",
		"The same application's secret. Nothing is looked up without both.",
	),
});
type Config = typeof Config.Type;

const yearOf = (g: IgdbGame): number | undefined =>
	g.first_release_date
		? new Date(g.first_release_date * 1000).getUTCFullYear()
		: undefined;

const labelOf = (g: IgdbGame): string => {
	const year = yearOf(g);
	return year ? `${g.name} (${year})` : g.name;
};

const normalize = (s: string): string =>
	s
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, " ")
		.trim();

/** Among search hits: the same name first, then the entry's year, then the first hit. */
export const bestHit = (
	hits: ReadonlyArray<IgdbGame>,
	title: string,
	year: number | null | undefined,
): IgdbGame | undefined => {
	const same = hits.filter((h) => normalize(h.name) === normalize(title));
	const pool = same.length > 0 ? same : hits;
	return (
		(year != null ? pool.find((h) => yearOf(h) === year) : undefined) ?? pool[0]
	);
};

/** A Steam game's appid: its `ids`, else a `steam:<appid>` id. A 64-bit shortcut id is no store app. */
export const steamAppid = (e: LibraryEntry): string | undefined => {
	if (e.ids?.steam) return e.ids.steam;
	const m = /^steam:(\d{1,10})$/.exec(e.id);
	return m?.[1] && Number(m[1]) < 2 ** 32 ? m[1] : undefined;
};

/** The store ids worth an exact lookup, Steam first. */
export const storeIds = (
	e: LibraryEntry,
): ReadonlyArray<readonly [number, string]> => {
	const out: Array<readonly [number, string]> = [];
	const steam = steamAppid(e);
	if (steam) out.push([SOURCES.steam, steam]);
	if (e.ids?.gog) out.push([SOURCES.gog, e.ids.gog]);
	if (e.ids?.epic) out.push([SOURCES.epic, e.ids.epic]);
	return out;
};

const names = (g: IgdbGame, role: "developer" | "publisher") => {
	const list = (g.involved_companies ?? [])
		.filter((c) => c[role] && c.company?.name)
		.map((c) => c.company?.name as string);
	return list.length > 0 ? [...new Set(list)].join(", ") : undefined;
};

/** The most players one screen takes: offline multiplayer or couch co-op, whichever is higher. */
export const localPlayers = (g: IgdbGame): number | undefined => {
	const most = Math.max(
		0,
		...(g.multiplayer_modes ?? []).flatMap((m) => [
			m.offlinemax ?? 0,
			m.offlinecoopmax ?? 0,
		]),
	);
	return most > 0 ? most : undefined;
};

/** The game's ratings by the boards the host knows; every other board's is left out. */
export const ageRatings = (g: IgdbGame): AgeRating[] => {
	const named = (g.age_ratings ?? []).map((r) => {
		const rating = r.rating_category?.rating?.trim().toUpperCase();
		return `${r.organization?.name?.trim().toUpperCase()} ${rating === "E10" ? "E10+" : rating}`;
	});
	return AgeRating.literals.filter((known) => named.includes(known));
};

export const toFound = (g: IgdbGame): Found => {
	const genres = (g.genres ?? []).flatMap((x) => (x.name ? [x.name] : []));
	const hero = g.artworks?.[0]?.image_id;
	const ages = ageRatings(g);
	return {
		meta: {
			description: g.summary?.trim() || undefined,
			developer: names(g, "developer"),
			publisher: names(g, "publisher"),
			release_year: yearOf(g),
			genres: genres.length > 0 ? genres : undefined,
			players: localPlayers(g),
			...(ages.length > 0 ? { age_ratings: ages } : {}),
		},
		art: {
			portrait: g.cover
				? imageUrl(g.cover.image_id, "cover_big_2x")
				: undefined,
			hero: hero ? imageUrl(hero, "1080p") : undefined,
		},
	};
};

const toMatch = (g: IgdbGame): Match => ({
	key: String(g.id),
	label: labelOf(g),
});

const client = (cfg: Config) =>
	makeClient(cfg.clientId.trim(), cfg.clientSecret.trim());

export const plugin = defineMetadataPlugin({
	name: "igdb",
	title: "IGDB",
	configSchema: Config,
	matching: "search",
	// A higher number asks again for every game already looked up. 2 added age ratings.
	matcherVersion: 2,
	offers: {
		art: ["portrait", "hero"],
		meta: [
			"description",
			"developer",
			"publisher",
			"release_year",
			"genres",
			"players",
			"age_ratings",
		],
	},
	notReady: (cfg) =>
		cfg.clientId.trim() && cfg.clientSecret.trim()
			? undefined
			: "Add a Twitch client ID and secret in this source's settings.",
	match: (entry, cfg, pin) =>
		Effect.gen(function* () {
			const igdb = client(cfg);
			if (pin) {
				const g = yield* igdb.game(pin);
				return g ? toMatch(g) : null;
			}
			for (const [source, uid] of storeIds(entry)) {
				const g = yield* igdb.byStore(source, uid);
				if (g) return toMatch(g);
			}
			const hits = yield* igdb.search(entry.title);
			const hit = bestHit(hits, entry.title, entry.release_year);
			return hit ? toMatch(hit) : null;
		}),
	fetch: (match, _entry, cfg) =>
		client(cfg)
			.game(match.key)
			.pipe(Effect.map((g) => (g ? toFound(g) : {}))),
	search: (term, _entry, cfg) =>
		client(cfg)
			.search(term)
			.pipe(
				Effect.map((hits) =>
					hits.map((g) => ({
						key: String(g.id),
						label: labelOf(g),
						thumb: g.cover ? imageUrl(g.cover.image_id, "cover_small") : null,
					})),
				),
			),
	images: (match, kind, cfg) =>
		client(cfg)
			.game(match.key)
			.pipe(
				Effect.map((g): Image[] => {
					if (!g) return [];
					if (kind === "portrait" && g.cover) {
						return [
							{
								url: imageUrl(g.cover.image_id, "cover_big_2x"),
								thumb: imageUrl(g.cover.image_id, "cover_small"),
								label: "Cover",
							},
						];
					}
					if (kind === "hero") {
						return (g.artworks ?? []).map((a) => ({
							url: imageUrl(a.image_id, "1080p"),
							thumb: imageUrl(a.image_id, "screenshot_med"),
							...(a.width && a.height
								? {
										label: `${a.width}×${a.height}`,
										width: a.width,
										height: a.height,
									}
								: {}),
						}));
					}
					return [];
				}),
			),
});
