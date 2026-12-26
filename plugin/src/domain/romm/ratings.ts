// A RomM title's age ratings as the host names them: `PEGI 12`, `ESRB T`, `USK 6`. RomM's merged
// `metadatum.age_ratings` drops the board, so they are read from what each provider gave.

/** The ESRB's letters without `+` and `-`. `KA` is what it called `E` before 1998. */
const ESRB: Readonly<Record<string, string>> = {
	KA: "E",
	E: "E",
	E10: "E10+",
	T: "T",
	M: "M",
	AO: "AO",
};

const ratingName = (board: unknown, said: unknown): string | undefined => {
	if (typeof board !== "string" || typeof said !== "string") return undefined;
	const b = board.trim().toUpperCase();
	if (b === "ESRB") {
		// LaunchBox may add the word: `T - Teen`.
		const code = said
			.split(" - ")[0]
			?.toUpperCase()
			.replace(/[^A-Z0-9]/g, "");
		const letter = ESRB[code ?? ""];
		return letter && `ESRB ${letter}`;
	}
	if (b !== "PEGI" && b !== "USK") return undefined;
	const age = /\d+/.exec(said)?.[0];
	return age && `${b} ${age}`;
};

const at = (x: unknown, key: string): unknown =>
	x !== null && typeof x === "object"
		? (x as Record<string, unknown>)[key]
		: undefined;
const list = (x: unknown): unknown[] => (Array.isArray(x) ? x : []);

/**
 * The ratings in one title of RomM's answer. A list the user typed (`PEGI:12`) stands for every
 * provider's, as it does in RomM. `undefined` when the answer left the providers' data out.
 */
export const ageRatingsOf = (rom: unknown): string[] | undefined => {
	const names = (pairs: ReadonlyArray<readonly [unknown, unknown]>) => [
		...new Set(pairs.flatMap(([board, said]) => ratingName(board, said) ?? [])),
	];
	const typed = at(at(rom, "manual_metadata"), "age_ratings");
	if (Array.isArray(typed)) {
		return names(
			typed.map((t) => {
				const [board, said] = String(t).split(":");
				return [board, said] as const;
			}),
		);
	}
	const providers = ["igdb_metadata", "ss_metadata", "gog_metadata"].map((k) =>
		at(rom, k),
	);
	const launchbox = at(rom, "launchbox_metadata");
	if ([...providers, launchbox].every((p) => p === null || p === undefined)) {
		return undefined;
	}
	return names([
		...providers.flatMap((p) =>
			list(at(p, "age_ratings")).map(
				(r) => [at(r, "category"), at(r, "rating")] as const,
			),
		),
		["ESRB", at(launchbox, "esrb")],
	]);
};
