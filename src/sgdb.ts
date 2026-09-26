// The SteamGridDB API v2 calls this source makes. Every request carries the key, refuses redirects,
// times out after 10 s and caps the body — the kit's fetch posture — and maps the two answers that
// stop a round: a refused key and a rate limit.
import {
	SourceRateLimited,
	SourceUnauthorized,
} from "@punktfunk/plugin-kit/metadata";
import { Data, Effect } from "effect";

const BASE = "https://www.steamgriddb.com/api/v2";
const MAX_BYTES = 4 * 1024 * 1024;
const TIMEOUT_MS = 10_000;
/** Static images only, and nothing NSFW or joke-styled — what the ROM Manager asked for too. */
const SAFE = "types=static&nsfw=false&humor=false";

export interface SgdbGame {
	readonly id: number;
	readonly name: string;
	/** Unix seconds. */
	readonly release_date?: number;
}

export interface SgdbImage {
	readonly url: string;
	readonly thumb?: string;
	readonly width: number;
	readonly height: number;
	readonly style?: string;
}

export class SgdbError extends Data.TaggedError("SgdbError")<{
	readonly path: string;
	readonly status?: number;
	readonly cause?: unknown;
}> {
	override get message(): string {
		const why =
			this.status !== undefined
				? `HTTP ${this.status}`
				: this.cause instanceof Error
					? this.cause.message
					: String(this.cause);
		return `SteamGridDB ${this.path}: ${why}`;
	}
}

export type Failure = SgdbError | SourceRateLimited | SourceUnauthorized;
export type Fetch = (url: string, init: RequestInit) => Promise<Response>;

const readCapped = async (res: Response): Promise<string> => {
	const declared = Number(res.headers.get("content-length"));
	if (Number.isFinite(declared) && declared > MAX_BYTES) {
		throw new Error(`body larger than ${MAX_BYTES} bytes`);
	}
	const buf = await res.arrayBuffer();
	if (buf.byteLength > MAX_BYTES) {
		throw new Error(`body larger than ${MAX_BYTES} bytes`);
	}
	return new TextDecoder().decode(buf);
};

/** `Retry-After` in seconds, else a minute. */
const retryAfterMs = (header: string | null): number => {
	const s = Number(header);
	return Number.isFinite(s) && s > 0 ? s * 1000 : 60_000;
};

export const makeClient = (apiKey: string, fetchImpl: Fetch = fetch) => {
	/** An endpoint's `data`, or `null` for a 404 (an unknown id is an answer, not a failure). */
	const get = <T>(path: string): Effect.Effect<T | null, Failure> =>
		Effect.tryPromise({
			try: async () => {
				const res = await fetchImpl(`${BASE}${path}`, {
					headers: { authorization: `Bearer ${apiKey}` },
					redirect: "manual",
					signal: AbortSignal.timeout(TIMEOUT_MS),
				});
				return {
					status: res.status,
					retryAfter: res.headers.get("retry-after"),
					text: res.ok ? await readCapped(res) : "",
				};
			},
			catch: (cause) => new SgdbError({ path, cause }),
		}).pipe(
			Effect.flatMap((r): Effect.Effect<T | null, Failure> => {
				if (r.status === 401 || r.status === 403) {
					return Effect.fail(
						new SourceUnauthorized({
							reason:
								"SteamGridDB refused the API key. Check it in this source's settings.",
						}),
					);
				}
				if (r.status === 429) {
					return Effect.fail(
						new SourceRateLimited({ retryAfterMs: retryAfterMs(r.retryAfter) }),
					);
				}
				if (r.status === 404) return Effect.succeed(null);
				if (r.status < 200 || r.status >= 300) {
					return Effect.fail(new SgdbError({ path, status: r.status }));
				}
				return Effect.try({
					try: () => (JSON.parse(r.text) as { data?: T }).data ?? null,
					catch: (cause) => new SgdbError({ path, cause }),
				});
			}),
		);
	const list = <T>(path: string) =>
		get<T[]>(path).pipe(Effect.map((d) => (Array.isArray(d) ? d : [])));

	return {
		search: (term: string) =>
			list<SgdbGame>(`/search/autocomplete/${encodeURIComponent(term)}`),
		game: (id: string) => get<SgdbGame>(`/games/id/${encodeURIComponent(id)}`),
		gameBySteam: (appid: string) =>
			get<SgdbGame>(`/games/steam/${encodeURIComponent(appid)}`),
		grids: (id: string) =>
			list<SgdbImage>(`/grids/game/${encodeURIComponent(id)}?${SAFE}`),
		heroes: (id: string) =>
			list<SgdbImage>(`/heroes/game/${encodeURIComponent(id)}?${SAFE}`),
		logos: (id: string) =>
			list<SgdbImage>(`/logos/game/${encodeURIComponent(id)}?${SAFE}`),
	};
};

export type SgdbClient = ReturnType<typeof makeClient>;
