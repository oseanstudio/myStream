// libretro-thumbnails box art: a filename convention on a CDN, no API and no key. A name ladder
// (exact → own region → common regions → bare title), each checked with one HEAD.
import type { NoIntroName } from "./titles.js";

const BASE = "https://thumbnails.libretro.com";
const REGION_FALLBACKS = ["USA", "World", "Europe", "Japan"];
const TIMEOUT_MS = 10_000;

/** libretro replaces `& * / : \` < > ? \ | "` with `_` in file names. */
export const sanitizeName = (name: string): string =>
	name.replace(/[&*/:`<>?\\|"]/g, "_").trim();

export const boxartUrl = (system: string, name: string): string =>
	`${BASE}/${encodeURIComponent(system)}/Named_Boxarts/${encodeURIComponent(sanitizeName(name))}.png`;

/** The ladder's names, de-duplicated, in order. */
export const candidateNames = (n: NoIntroName): string[] =>
	[
		...new Set([
			n.full,
			...(n.region ? [`${n.base} (${n.region})`] : []),
			...REGION_FALLBACKS.map((r) => `${n.base} (${r})`),
			n.base,
		]),
	].filter(Boolean);

export type Probe = (url: string) => Promise<"hit" | "miss" | "error">;

/** A 2xx is a hit and a 4xx a miss; a redirect, a 5xx or no answer is an error worth retrying. */
export const headProbe: Probe = async (url) => {
	try {
		const res = await fetch(url, {
			method: "HEAD",
			redirect: "manual",
			signal: AbortSignal.timeout(TIMEOUT_MS),
		});
		if (res.status >= 200 && res.status < 300) return "hit";
		return res.status >= 400 && res.status < 500 ? "miss" : "error";
	} catch {
		return "error";
	}
};

/**
 * The first name on the ladder that exists, or `undefined` when every one is a definite miss.
 * Throws when the answer is unknown, so the lookup is retried rather than cached as a miss.
 */
export const findBoxart = async (
	system: string,
	name: NoIntroName,
	probe: Probe = headProbe,
): Promise<string | undefined> => {
	let unsure = false;
	for (const candidate of candidateNames(name)) {
		const url = boxartUrl(system, candidate);
		const answer = await probe(url);
		if (answer === "hit") return url;
		if (answer === "error") unsure = true;
	}
	if (unsure) throw new Error("thumbnails.libretro.com didn't answer");
	return undefined;
};
