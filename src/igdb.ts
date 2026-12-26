// The IGDB API v4 calls this source makes. A Twitch app token authenticates every request; it is
// kept per client ID and fetched again once when IGDB answers 401. Requests refuse redirects, time
// out after 10 s, cap the body and are spaced to stay under IGDB's four requests a second.
import {
	SourceRateLimited,
	SourceUnauthorized,
} from "@punktfunk/plugin-kit/metadata";
import { Data, Effect } from "effect";

const TOKEN_URL = "https://id.twitch.tv/oauth2/token";
const BASE = "https://api.igdb.com/v4";
const IMAGE_BASE = "https://images.igdb.com/igdb/image/upload";
const MAX_BYTES = 4 * 1024 * 1024;
const TIMEOUT_MS = 10_000;
/** 4 requests a second is IGDB's limit; 260 ms apart keeps a margin. */
const GAP_MS = 260;

/** `external_game_source` ids for the stores whose ids library plugins send. */
export const SOURCES = { steam: 1, gog: 5, epic: 26 } as const;

const GAME_FIELDS = [
	"name",
	"first_release_date",
	"summary",
	"genres.name",
	"involved_companies.developer",
	"involved_companies.publisher",
	"involved_companies.company.name",
	"cover.image_id",
	"artworks.image_id",
	"artworks.width",
	"artworks.height",
	"multiplayer_modes.offlinemax",
	"multiplayer_modes.offlinecoopmax",
	"age_ratings.organization.name",
	"age_ratings.rating_category.rating",
].join(",");

export interface IgdbImage {
	readonly image_id: string;
	readonly width?: number;
	readonly height?: number;
}

export interface IgdbGame {
	readonly id: number;
	readonly name: string;
	/** Unix seconds. */
	readonly first_release_date?: number;
	readonly summary?: string;
	readonly genres?: ReadonlyArray<{ readonly name?: string }>;
	readonly involved_companies?: ReadonlyArray<{
		readonly developer?: boolean;
		readonly publisher?: boolean;
		readonly company?: { readonly name?: string };
	}>;
	readonly cover?: IgdbImage;
	readonly artworks?: ReadonlyArray<IgdbImage>;
	readonly multiplayer_modes?: ReadonlyArray<{
		readonly offlinemax?: number;
		readonly offlinecoopmax?: number;
	}>;
	readonly age_ratings?: ReadonlyArray<{
		readonly organization?: { readonly name?: string };
		readonly rating_category?: { readonly rating?: string };
	}>;
}

export class IgdbError extends Data.TaggedError("IgdbError")<{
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
		return `IGDB ${this.path}: ${why}`;
	}
}

export type Failure = IgdbError | SourceRateLimited | SourceUnauthorized;
export type Fetch = (url: string, init: RequestInit) => Promise<Response>;

/** An image URL at one of IGDB's named sizes (`cover_big_2x`, `1080p`, …). */
export const imageUrl = (imageId: string, size: string): string =>
	`${IMAGE_BASE}/t_${size}/${imageId}.jpg`;

/** Search text without the characters that would end an Apicalypse string. */
export const searchTerm = (s: string): string =>
	s
		.replace(/["\\;]/g, " ")
		.replace(/\s+/g, " ")
		.trim();

/** A store id safe to quote into a query. Anything else is not looked up. */
export const validUid = (s: string): boolean =>
	/^[A-Za-z0-9._:-]{1,128}$/.test(s);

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

interface Token {
	readonly value: string;
	readonly expiresAt: number;
}

interface Answer {
	readonly status: number;
	readonly retryAfter: string | null;
	readonly text: string;
}

// ponytail: one process-wide request slot, shared by every client; per-key slots if two keys ever run.
let nextSlot = 0;
const waitForSlot = (gapMs: number) =>
	Effect.promise(() => {
		const now = Date.now();
		const at = Math.max(now, nextSlot);
		nextSlot = at + gapMs;
		return new Promise<void>((resolve) => setTimeout(resolve, at - now));
	});

const tokens = new Map<string, Token>();

const unauthorized = () =>
	new SourceUnauthorized({
		reason:
			"Twitch refused the client ID or secret. Check them in this source's settings.",
	});

export interface ClientOptions {
	readonly fetch?: Fetch;
	readonly gapMs?: number;
	readonly now?: () => number;
}

export const makeClient = (
	clientId: string,
	clientSecret: string,
	opts: ClientOptions = {},
) => {
	const fetchImpl = opts.fetch ?? fetch;
	const gapMs = opts.gapMs ?? GAP_MS;
	const now = opts.now ?? Date.now;
	const cacheKey = `${clientId}\0${clientSecret}`;

	const send = (url: string, init: RequestInit, path: string) =>
		Effect.tryPromise({
			try: async (): Promise<Answer> => {
				const res = await fetchImpl(url, {
					...init,
					redirect: "manual",
					signal: AbortSignal.timeout(TIMEOUT_MS),
				});
				return {
					status: res.status,
					retryAfter: res.headers.get("retry-after"),
					text: res.ok ? await readCapped(res) : "",
				};
			},
			catch: (cause) => new IgdbError({ path, cause }),
		});

	const parse = <T>(path: string, text: string) =>
		Effect.try({
			try: () => JSON.parse(text) as T,
			catch: (cause) => new IgdbError({ path, cause }),
		});

	/** The cached app token unless it expires within a minute or `fresh` asks for a new one. */
	const token = (fresh: boolean): Effect.Effect<string, Failure> => {
		const cached = tokens.get(cacheKey);
		if (!fresh && cached && cached.expiresAt - 60_000 > now()) {
			return Effect.succeed(cached.value);
		}
		const q = new URLSearchParams({
			client_id: clientId,
			client_secret: clientSecret,
			grant_type: "client_credentials",
		});
		return send(`${TOKEN_URL}?${q}`, { method: "POST" }, "token").pipe(
			Effect.flatMap((r): Effect.Effect<string, Failure> => {
				if (r.status === 400 || r.status === 401 || r.status === 403) {
					return Effect.fail(unauthorized());
				}
				if (r.status === 429) {
					return Effect.fail(
						new SourceRateLimited({ retryAfterMs: retryAfterMs(r.retryAfter) }),
					);
				}
				if (r.status < 200 || r.status >= 300) {
					return Effect.fail(
						new IgdbError({ path: "token", status: r.status }),
					);
				}
				return parse<{ access_token?: string; expires_in?: number }>(
					"token",
					r.text,
				).pipe(
					Effect.flatMap((t) => {
						if (!t.access_token) {
							return Effect.fail(new IgdbError({ path: "token" }));
						}
						tokens.set(cacheKey, {
							value: t.access_token,
							expiresAt: now() + (t.expires_in ?? 3600) * 1000,
						});
						return Effect.succeed(t.access_token);
					}),
				);
			}),
		);
	};

	const post = (endpoint: string, body: string, bearer: string) =>
		waitForSlot(gapMs).pipe(
			Effect.andThen(
				send(
					`${BASE}/${endpoint}`,
					{
						method: "POST",
						headers: {
							"client-id": clientId,
							authorization: `Bearer ${bearer}`,
							accept: "application/json",
						},
						body,
					},
					endpoint,
				),
			),
		);

	/** Rows an Apicalypse query returns. A 401 gets one new token; a second one is a refused key. */
	const query = <T>(
		endpoint: string,
		body: string,
	): Effect.Effect<T[], Failure> =>
		token(false).pipe(
			Effect.flatMap((t) => post(endpoint, body, t)),
			Effect.flatMap((r) =>
				r.status === 401
					? token(true).pipe(Effect.flatMap((t) => post(endpoint, body, t)))
					: Effect.succeed(r),
			),
			Effect.flatMap((r): Effect.Effect<T[], Failure> => {
				if (r.status === 401 || r.status === 403) {
					return Effect.fail(unauthorized());
				}
				if (r.status === 429) {
					return Effect.fail(
						new SourceRateLimited({ retryAfterMs: retryAfterMs(r.retryAfter) }),
					);
				}
				if (r.status < 200 || r.status >= 300) {
					return Effect.fail(
						new IgdbError({ path: endpoint, status: r.status }),
					);
				}
				return parse<unknown>(endpoint, r.text).pipe(
					Effect.map((rows) => (Array.isArray(rows) ? (rows as T[]) : [])),
				);
			}),
		);

	return {
		/** The game a store id belongs to, with its name and release date. */
		byStore: (
			source: number,
			uid: string,
		): Effect.Effect<IgdbGame | null, Failure> =>
			validUid(uid)
				? query<{ game?: IgdbGame }>(
						"external_games",
						`fields game.id,game.name,game.first_release_date; where external_game_source = ${source} & uid = "${uid}"; limit 1;`,
					).pipe(Effect.map((rows) => rows[0]?.game ?? null))
				: Effect.succeed(null),
		game: (id: string): Effect.Effect<IgdbGame | null, Failure> =>
			/^\d{1,12}$/.test(id)
				? query<IgdbGame>(
						"games",
						`fields ${GAME_FIELDS}; where id = ${id}; limit 1;`,
					).pipe(Effect.map((rows) => rows[0] ?? null))
				: Effect.succeed(null),
		/** Base games for a title: editions (`version_parent`) are left out. */
		search: (term: string): Effect.Effect<IgdbGame[], Failure> => {
			const clean = searchTerm(term);
			return clean
				? query<IgdbGame>(
						"games",
						`search "${clean}"; fields name,first_release_date,cover.image_id; where version_parent = null; limit 20;`,
					)
				: Effect.succeed([]);
		},
	};
};

export type IgdbClient = ReturnType<typeof makeClient>;
