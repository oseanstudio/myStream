// Age ratings of the Epic, Amazon and GOG games Lutris starts, as the host names them. Epic's and
// Amazon's are in records Lutris keeps; GOG's come from its public product API. The same file is
// in punktfunk-plugin-heroic.
import { makeCacheStore, pluginInfoLayer } from "@punktfunk/plugin-kit";
import { fetchJson } from "@punktfunk/plugin-kit/library";
import { Effect, Schema } from "effect";

const at = (x: unknown, ...keys: string[]): unknown =>
	keys.reduce<unknown>(
		(o, k) =>
			o !== null && typeof o === "object"
				? (o as Record<string, unknown>)[k]
				: undefined,
		x,
	);

/** The ESRB's letters by its words, `E10+` before the `E` it also starts with. */
const ESRB = [
	["EVERYONE10", "E10+"],
	["EVERYONE", "E"],
	["TEEN", "T"],
	["MATURE", "M"],
	["ADULTSONLY", "AO"],
] as const;

/** Amazon's words for a USK age. Every other store gives the number. */
const AGES: Readonly<Record<string, string>> = {
	WITHOUTAGELIMITATION: "0",
	SIX: "6",
	TWELVE: "12",
	SIXTEEN: "16",
	EIGHTEEN: "18",
};

/**
 * One board's rating as the host names it (`ESRB T`, `PEGI 12`, `USK 6`), from a store's words
 * for it: `Teen`, `everyone_10_plus`, `USK ab 12`. `undefined` for words that name no
 * rating, such as `rating_pending`.
 */
export const ratingName = (
	board: "ESRB" | "PEGI" | "USK",
	said: unknown,
): string | undefined => {
	if (typeof said !== "string" && typeof said !== "number") return undefined;
	const word = String(said)
		.toUpperCase()
		.replace(/[^A-Z0-9]/g, "");
	const rating =
		board === "ESRB"
			? ESRB.find(([start]) => word.startsWith(start))?.[1]
			: (/\d+/.exec(word)?.[0] ?? AGES[word]);
	return rating ? `${board} ${rating}` : undefined;
};

const known = (names: ReadonlyArray<string | undefined>): string[] =>
	names.filter((n) => n !== undefined);

/** From an Epic catalog item. Epic fills `ageGatings` for few games. */
export const epicRatings = (item: unknown): string[] =>
	known(
		(["ESRB", "PEGI", "USK"] as const).map((board) =>
			ratingName(board, at(item, "ageGatings", board, "gameRating")),
		),
	);

/** From one game of Amazon's library answer. */
export const amazonRatings = (game: unknown): string[] => {
	const details = at(game, "product", "productDetail", "details");
	return known([
		ratingName("ESRB", at(details, "esrbRating")),
		ratingName("PEGI", at(details, "pegiRating")),
		ratingName("USK", at(details, "uskRating")),
	]);
};

/** From `api.gog.com/v2/games/<id>`. */
export const gogRatings = (product: unknown): string[] => {
	const e = at(product, "_embedded");
	return known([
		ratingName("ESRB", at(e, "esrbRating", "category", "name")),
		ratingName("PEGI", at(e, "pegiRating", "ageRating")),
		ratingName("USK", at(e, "uskRating", "ageRating")),
	]);
};

/** Ids whose lookup failed in this process: retried after a restart, not on every poll. */
const failed = new Set<string>();

/** The ratings of these GOG products by id. GOG is asked once for each, four at a time. */
export const lookUpGog = (plugin: string, ids: readonly string[]) =>
	Effect.gen(function* () {
		const cache = yield* makeCacheStore({
			schema: Schema.Record(Schema.String, Schema.Array(Schema.String)),
			empty: {},
			fileName: "gog-ratings.json",
		}).pipe(Effect.provide(pluginInfoLayer({ name: plugin })));
		const had = yield* cache.get;
		const missing = ids.filter(
			(id) => /^\d+$/.test(id) && !(id in had) && !failed.has(id),
		);
		const fetched = yield* Effect.forEach(
			missing,
			(id) =>
				fetchJson(`https://api.gog.com/v2/games/${id}?locale=en-US`).pipe(
					Effect.map((v) => [id, gogRatings(v)] as const),
					Effect.catch(() =>
						Effect.sync(() => {
							failed.add(id);
							return undefined;
						}),
					),
				),
			{ concurrency: 4 },
		);
		const found: Record<string, readonly string[]> = Object.fromEntries(
			fetched.filter((x) => x !== undefined),
		);
		if (Object.keys(found).length > 0) {
			yield* cache.update((c) => ({ ...c, ...found })).pipe(Effect.ignore);
		}
		return { ...had, ...found };
	});

/** Lay ratings over an entry. A host that knows no ratings ignores them. */
export const withRatings = <T extends object>(
	entry: T,
	ratings: readonly string[] | undefined,
): T => (ratings?.length ? { ...entry, age_ratings: ratings } : entry);
