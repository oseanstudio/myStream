// Age ratings in Amazon's words, as the host names them.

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
 * for it: `everyone_10_plus`, `ages_12_and_over`, `16`. `undefined` for words that name no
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
