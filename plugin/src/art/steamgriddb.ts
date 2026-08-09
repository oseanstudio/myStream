// The preferred art provider: SteamGridDB (what Steam ROM Manager uses). Fuzzy-matches a title to a
// SteamGridDB game, then pulls the four art types the host's `Artwork` wants: a 600x900 portrait
// capsule (grid), a horizontal header (grid), a hero background, and a transparent logo.
//
// Auth is a Bearer API key (free, per-user, from steamgriddb.com profile preferences) — so, unlike
// libretro, this is opt-in. The cache verdict is keyed on a hash of the key (`id` below), so changing
// or adding a key re-resolves everything; a bad key fails fast (one 401), logs once, and short-circuits
// the rest of the run instead of hammering the API.

import { createHash } from "node:crypto";
import type { Artwork } from "@punktfunk/plugin-kit/wire";

import type { Platform } from "../domain/platforms.js";
import type { ParsedTitle } from "../domain/titles.js";
import {
	type ArtCandidate,
	type ArtIdentity,
	type ArtProvider,
	pinnedGameId,
} from "./provider.js";

const BASE = "https://www.steamgriddb.com/api/v2";

/** The provider family a stored `artGameId` pin names — see {@link pinnedGameId}. */
const FAMILY = "steamgriddb";

interface SgdbGame {
	id: number;
	name: string;
}
interface SgdbImage {
	url: string;
	width: number;
	height: number;
	/** SteamGridDB's own downscaled preview. Preferred for the picker — a full 600×900 grid per
	 *  candidate is megabytes of cover art to render at thumbnail size. */
	thumb?: string;
}

/** How many candidates the picker gets. Each one costs an extra grids request for its thumb, so
 *  this is a request budget as much as a list length — and a list longer than this stops being
 *  scannable anyway. */
const SEARCH_LIMIT = 8;

/** Injectable fetch (tests) — defaults to global fetch. */
export type SgdbFetch = typeof fetch;

export class SteamGridDbProvider implements ArtProvider {
	readonly id: string;
	readonly matcherVersion = 1;
	private authFailed = false;

	constructor(
		private readonly apiKey: string,
		private readonly fetchImpl: SgdbFetch = fetch,
		private readonly log: (line: string) => void = () => {},
	) {
		// The key fingerprint scopes cached verdicts to this key: change the key → re-resolve, without
		// ever storing the key itself in the cache file.
		const fp = createHash("sha256").update(apiKey).digest("hex").slice(0, 8);
		this.id = `${FAMILY}:${fp}`;
	}

	/** GET a SteamGridDB endpoint → its `data`. `null` = auth-disabled (skip); throws on transient errors. */
	private async get(pathAndQuery: string): Promise<unknown[] | null> {
		if (this.authFailed) return null;
		const res = await this.fetchImpl(`${BASE}${pathAndQuery}`, {
			headers: { authorization: `Bearer ${this.apiKey}` },
		});
		if (res.status === 401 || res.status === 403) {
			this.authFailed = true;
			this.log(
				"art: SteamGridDB rejected the API key (401/403) — check art.steamGridDbKey",
			);
			return null;
		}
		if (!res.ok) throw new Error(`SteamGridDB HTTP ${res.status}`);
		const body = (await res.json()) as { success?: boolean; data?: unknown };
		return Array.isArray(body.data) ? body.data : [];
	}

	/** Like `get`, but a transient failure yields `[]` (used for the nice-to-have hero/logo fetches). */
	private async getSafe(pathAndQuery: string): Promise<unknown[]> {
		try {
			return (await this.get(pathAndQuery)) ?? [];
		} catch {
			return [];
		}
	}

	/**
	 * The candidates for a term — what the cover picker lists so the operator can choose.
	 *
	 * Autocomplete returns names and ids only, so each candidate needs its own grids lookup to get
	 * a cover. That is one request per row, which is why the list is capped: the picker is meant to
	 * be glanced at, and an uncapped term like "mario" would fan out to dozens of calls.
	 *
	 * Thumbs are strictly best-effort (`getSafe`) — a candidate that fails to produce one still
	 * belongs in the list, it just shows a placeholder. Losing the whole search because one cover
	 * lookup 500'd would be a much worse trade.
	 */
	async search(term: string): Promise<ArtCandidate[]> {
		const t = term.trim();
		if (!t) return [];
		const games = (await this.get(
			`/search/autocomplete/${encodeURIComponent(t)}`,
		)) as SgdbGame[] | null;
		const top = (games ?? []).slice(0, SEARCH_LIMIT);
		return Promise.all(
			top.map(async (g) => {
				const grids = (await this.getSafe(
					`/grids/game/${g.id}?types=static&nsfw=false&humor=false&limit=1&dimensions=600x900`,
				)) as SgdbImage[];
				const cover = grids[0];
				return {
					id: String(g.id),
					name: g.name,
					thumb: cover?.thumb ?? cover?.url ?? null,
				};
			}),
		);
	}

	async resolve(
		_platform: Platform,
		parsed: ParsedTitle,
		identity?: ArtIdentity,
	): Promise<Artwork | null> {
		// A pinned game skips searching entirely — being a CHOICE rather than a better guess is the
		// whole point, and search is exactly the step that produced the wrong cover.
		const pinned = pinnedGameId(FAMILY, identity?.gameId);
		if (pinned !== undefined) return this.artForGame(pinned);

		const term = (
			identity?.title ||
			parsed.displayTitle ||
			parsed.noIntroName
		).trim();
		if (!term) return null;

		const games = (await this.get(
			`/search/autocomplete/${encodeURIComponent(term)}`,
		)) as SgdbGame[] | null;
		if (games === null) return null; // auth disabled
		const game = games[0];
		if (!game) return null; // definitive: no match
		return this.artForGame(String(game.id));
	}

	/** Pull the four art types for one known SteamGridDB game id. */
	private async artForGame(gameId: string): Promise<Artwork | null> {
		// Portrait + header both come from grids (classified by orientation); hero/logo are separate,
		// best-effort endpoints. Grids failing transiently should retry, so it isn't wrapped in getSafe.
		const grids = (await this.get(
			`/grids/game/${gameId}?types=static&nsfw=false&humor=false`,
		)) as SgdbImage[] | null;
		if (grids === null) return null; // auth disabled mid-run
		const [heroes, logos] = await Promise.all([
			this.getSafe(`/heroes/game/${gameId}?types=static`) as Promise<
				SgdbImage[]
			>,
			this.getSafe(`/logos/game/${gameId}`) as Promise<SgdbImage[]>,
		]);

		// Built mutable, returned as the (readonly) wire type.
		const art: {
			portrait?: string;
			hero?: string;
			logo?: string;
			header?: string;
		} = {};
		const portrait = pickGrid(grids, (i) => i.height > i.width, [
			[600, 900],
			[660, 930],
			[342, 482],
		]);
		const header = pickGrid(grids, (i) => i.width > i.height, [
			[460, 215],
			[920, 430],
		]);
		if (portrait) art.portrait = portrait;
		if (header) art.header = header;
		if (heroes[0]?.url) art.hero = heroes[0].url;
		if (logos[0]?.url) art.logo = logos[0].url;

		return Object.keys(art).length > 0 ? art : null;
	}
}

/** Pick the best grid matching `orient`, preferring the listed exact dimensions, else the first match. */
const pickGrid = (
	grids: SgdbImage[],
	orient: (i: SgdbImage) => boolean,
	preferred: [number, number][],
): string | undefined => {
	const matching = grids.filter((g) => g?.url && orient(g));
	for (const [w, h] of preferred) {
		const exact = matching.find((g) => g.width === w && g.height === h);
		if (exact) return exact.url;
	}
	return matching[0]?.url;
};
