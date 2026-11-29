// libretro-thumbnails box art: one repository per system on GitHub and a filename convention, no
// API and no key. A name ladder (exact → own region → common regions → bare title), each checked
// with one HEAD. A cover the repository keeps as a link answers as text that names its target.
import { SourceRateLimited } from "@punktfunk/plugin-kit/metadata";
import type { NoIntroName } from "./titles.js";

const BASE = "https://raw.githubusercontent.com/libretro-thumbnails";
const REGION_FALLBACKS = ["USA", "World", "Europe", "Japan"];
const TIMEOUT_MS = 10_000;
/** A link's text is a file name. Anything longer is not one. */
const MAX_LINK_BYTES = 512;
/** How long a source that answered for the canary counts as alive. */
const ALIVE_MS = 10 * 60_000;

/** libretro replaces `& * / : \` < > ? \ | "` with `_` in file names. */
export const sanitizeName = (name: string): string =>
	name.replace(/[&*/:`<>?\\|"]/g, "_").trim();

/** A system's box art folder: its repository is the system's name with `_` for each space. */
const folderUrl = (system: string): string =>
	`${BASE}/${encodeURIComponent(system.replace(/ /g, "_"))}/master/Named_Boxarts`;

export const boxartUrl = (system: string, name: string): string =>
	`${folderUrl(system)}/${encodeURIComponent(sanitizeName(name))}.png`;

/**
 * A cover that has been in libretro-thumbnails for years. A source that has it no longer is
 * broken, and its other misses mean nothing.
 */
export const canaryUrl = boxartUrl(
	"Nintendo - Nintendo 64",
	"Super Mario 64 (USA)",
);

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

/** A link names another file in the same folder. */
export interface Link {
	readonly link: string;
}
export type Answer = "hit" | "miss" | "error" | Link;
export type Probe = (url: string) => Promise<Answer>;

/** The file a link's text names, or `undefined` when the text is no plain `.png` file name. */
export const linkTarget = (text: string): string | undefined => {
	const name = text.trim();
	const plain =
		name.length > 4 &&
		name.length <= 255 &&
		name.toLowerCase().endsWith(".png") &&
		!/[/\\]/.test(name) &&
		![...name].some((c) => c.charCodeAt(0) < 0x20);
	return plain ? name : undefined;
};

/**
 * A 2xx image is a hit, a 2xx text a link, and only 404 a miss. A rate limit stops the round;
 * a redirect, any other status or no answer is an error worth retrying.
 */
export const headProbe: Probe = async (url) => {
	let res: Response;
	try {
		res = await fetch(url, {
			method: "HEAD",
			redirect: "manual",
			signal: AbortSignal.timeout(TIMEOUT_MS),
		});
	} catch {
		return "error";
	}
	if (res.status === 429) {
		const s = Number(res.headers.get("retry-after"));
		throw new SourceRateLimited({
			retryAfterMs: Number.isFinite(s) && s > 0 ? s * 1000 : 60_000,
		});
	}
	if (res.status === 404) return "miss";
	if (res.status < 200 || res.status >= 300) return "error";
	if ((res.headers.get("content-type") ?? "").startsWith("image/"))
		return "hit";
	try {
		const body = await fetch(url, {
			redirect: "manual",
			signal: AbortSignal.timeout(TIMEOUT_MS),
		});
		const size = Number(body.headers.get("content-length"));
		if (!body.ok || !(size <= MAX_LINK_BYTES)) return "error";
		const link = linkTarget(await body.text());
		return link ? { link } : "error";
	} catch {
		return "error";
	}
};

let aliveAt = 0;

/** The source still serves the canary. The real probe asks at most once per `ALIVE_MS`. */
const alive = async (probe: Probe): Promise<boolean> => {
	const cached = probe === headProbe;
	if (cached && Date.now() - aliveAt < ALIVE_MS) return true;
	const ok = (await probe(canaryUrl)) === "hit";
	if (ok && cached) aliveAt = Date.now();
	return ok;
};

/**
 * The first name on the ladder that exists, a link followed once, or `undefined` when every one
 * is a definite miss on a source that is alive. Throws when the answer is unknown, so the lookup
 * is retried rather than cached as a miss.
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
		if (typeof answer === "object") {
			const target = `${folderUrl(system)}/${encodeURIComponent(answer.link)}`;
			const linked = await probe(target);
			if (linked === "hit") return target;
			if (linked !== "miss") unsure = true;
		}
	}
	if (unsure || !(await alive(probe))) {
		throw new Error("libretro-thumbnails didn't answer");
	}
	return undefined;
};
