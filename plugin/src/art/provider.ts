// The art-provider seam (design §7, revised). Steam ROM Manager sources art from SteamGridDB; we make
// that the preferred provider (full portrait + hero + logo + header, fuzzy title match) and keep the
// keyless libretro-thumbnails source as a zero-setup fallback. Both implement `ArtProvider`, so the
// reconcile/warm code is provider-agnostic; the choice is `config.art.provider` (default `auto` =
// SteamGridDB when an API key is set, else libretro).

import type { Artwork } from "@punktfunk/plugin-kit/wire";
import type { Config, GameOverride } from "@rom-manager/contract";
import type { Platform } from "../domain/platforms.js";
import type { ParsedTitle } from "../domain/titles.js";
import { LibretroProvider } from "./libretro.js";
import { SteamGridDbProvider } from "./steamgriddb.js";

export type ArtLog = (line: string) => void;
const noopLog: ArtLog = () => {};

/**
 * How the operator has asked us to identify one title to the art provider.
 *
 * Wrong covers come from fuzzy search confidently returning the wrong game, so the cure cannot be a
 * better guess — it has to be a choice. `gameId` is that choice; `title` is the cheaper "search for
 * this instead" when a filename is merely unhelpful rather than ambiguous.
 */
export interface ArtIdentity {
	/** Search for this instead of the parsed title. */
	title?: string;
	/** An exact provider game id — beats {@link title} and skips searching entirely. */
	gameId?: string;
}

/**
 * The art identity implied by a per-game override.
 *
 * `title` deliberately falls back to the DISPLAY title override, because "I corrected the name, so
 * now find the right cover" is what an operator expects and what did not happen before: art resolved
 * from the parsed filename and never consulted the corrected title at all.
 */
export const artIdentity = (
	override: GameOverride | undefined,
): ArtIdentity | undefined => {
	const gameId = override?.artGameId?.trim();
	const title = (override?.artTitle ?? override?.title)?.trim();
	if (!gameId && !title) return undefined;
	return { ...(gameId ? { gameId } : {}), ...(title ? { title } : {}) };
};

/** One game an art provider offers for a search term — what the UI's cover picker lists. */
export interface ArtCandidate {
	/** Provider-local id, stored as `"<provider>:<id>"` in `gameOverrides[].artGameId`. */
	id: string;
	name: string;
	/** A small cover for the picker row; `null` when the provider offered none. */
	thumb: string | null;
}

/**
 * A stable fingerprint of an {@link ArtIdentity}, stored on the verdict.
 *
 * Without it a cached verdict stays "fresh" (same provider, same matcher version) after the operator
 * picks a different cover, so the pick would silently do nothing until the cache was deleted.
 */
export const identityKey = (identity: ArtIdentity | undefined): string =>
	`${identity?.gameId ?? ""}|${identity?.title ?? ""}`;

/**
 * The provider-local id inside a stored `"<family>:<id>"` pin, or `undefined` when the pin belongs
 * to a different provider.
 *
 * The family (`steamgriddb`) rather than the provider's full `id` (`steamgriddb:<key-hash>`) is what
 * a pin names, so changing the API key — which deliberately re-resolves every *searched* verdict —
 * does not throw away the operator's hand-picked covers.
 */
export const pinnedGameId = (
	family: string,
	gameId: string | undefined,
): string | undefined => {
	if (!gameId) return undefined;
	const sep = gameId.indexOf(":");
	if (sep <= 0) return undefined;
	const id = gameId.slice(sep + 1);
	return gameId.slice(0, sep) === family && id.length > 0 ? id : undefined;
};

/** One cached art verdict: the resolved artwork (or `null` = nothing found), tagged with
 *  the provider and its matcher version so a provider switch or algorithm bump re-resolves. */
export interface ArtVerdict {
	art: Artwork | null;
	provider: string;
	matcher: number;
	/**
	 * The {@link identityKey} this verdict was resolved under. Absent on verdicts written before
	 * cover picking existed, which read as the empty identity — correct, since that is what they
	 * were resolved with.
	 */
	identity?: string;
}

export interface ArtProvider {
	/** Stable id, stored in the cache verdict so a provider switch re-resolves. */
	readonly id: string;
	/** Bump to invalidate this provider's cached verdicts after an algorithm change. */
	readonly matcherVersion: number;
	/** Resolve artwork for a title, or `null` if nothing was found. Best-effort — never throws. */
	resolve(
		platform: Platform,
		parsed: ParsedTitle,
		identity?: ArtIdentity,
	): Promise<Artwork | null>;
	/**
	 * Candidate games for a search term — the cover picker's list. Optional: a provider with no
	 * searchable catalog (libretro-thumbnails is a filename convention, not a database) omits it,
	 * and the UI offers a free-text title override instead.
	 */
	search?(term: string): Promise<ArtCandidate[]>;
}

/**
 * `first`, and for a title it has nothing for, `second` — so a SteamGridDB miss is a libretro
 * cover instead of a blank tile. The id names both, so verdicts cached under `first` alone
 * re-resolve once and pick up the fallback. Picking a cover still searches `first`.
 */
export class FallbackProvider implements ArtProvider {
	readonly id: string;
	readonly matcherVersion: number;
	readonly search?: (term: string) => Promise<ArtCandidate[]>;
	private readonly first: ArtProvider;
	private readonly second: ArtProvider;

	constructor(first: ArtProvider, second: ArtProvider) {
		this.first = first;
		this.second = second;
		this.id = `${first.id}+${second.id}`;
		this.matcherVersion = first.matcherVersion * 100 + second.matcherVersion;
		if (first.search) this.search = first.search.bind(first);
	}

	async resolve(
		platform: Platform,
		parsed: ParsedTitle,
		identity?: ArtIdentity,
	): Promise<Artwork | null> {
		return (
			(await this.first.resolve(platform, parsed, identity)) ??
			this.second.resolve(platform, parsed, identity)
		);
	}
}

/** Pick the active provider for a config, or `null` when art is disabled / unavailable. */
export const selectArtProvider = (
	config: Config,
	log: ArtLog = noopLog,
): ArtProvider | null => {
	if (!config.art.enabled) return null;
	const key = config.art.steamGridDbKey?.trim();
	switch (config.art.provider) {
		case "libretro":
			return new LibretroProvider();
		case "steamgriddb":
			if (key) return new SteamGridDbProvider(key, fetch, log);
			log(
				"art: provider=steamgriddb but no API key set — no art will be fetched (set art.steamGridDbKey or use provider=auto)",
			);
			return null;
		default: // "auto"
			return key
				? new FallbackProvider(
						new SteamGridDbProvider(key, fetch, log),
						new LibretroProvider(),
					)
				: new LibretroProvider();
	}
};

/** One title needing art — the reconcile enumeration output the warmer iterates. */
export interface ArtTarget {
	externalId: string;
	platform: Platform;
	parsed: ParsedTitle;
	/** The operator's override for this title, when they set one. */
	identity?: ArtIdentity;
}

/** Run `fn` over `items` with bounded concurrency (art providers are network-bound; stay polite). */
const mapPool = async <T>(
	items: T[],
	limit: number,
	fn: (item: T) => Promise<void>,
): Promise<void> => {
	let i = 0;
	const workers = Array.from(
		{ length: Math.min(limit, items.length) },
		async () => {
			while (i < items.length) {
				const idx = i++;
				const item = items[idx];
				if (item !== undefined) await fn(item);
			}
		},
	);
	await Promise.all(workers);
};

/**
 * Populate `cache.art` (keyed by `external_id`) for every target missing a fresh verdict — a verdict is
 * fresh when it was produced by the *current* provider at its current matcher version. Returns the
 * number of titles (re)resolved. Verdicts (including "no art") are cached so we never re-probe.
 */
export const warmArt = async (
	provider: ArtProvider,
	targets: ArtTarget[],
	cache: { art: Record<string, ArtVerdict> },
	opts?: { concurrency?: number; log?: ArtLog },
): Promise<number> => {
	const log = opts?.log ?? noopLog;
	const stale = targets.filter((t) => {
		const v = cache.art[t.externalId];
		return (
			!v ||
			v.provider !== provider.id ||
			v.matcher !== provider.matcherVersion ||
			// A changed override must re-resolve, or picking the right cover would appear to do
			// nothing until someone deleted cache.json.
			(v.identity ?? "") !== identityKey(t.identity)
		);
	});
	let resolved = 0;
	await mapPool(stale, opts?.concurrency ?? 4, async (t) => {
		try {
			// A definitive result (artwork OR "no art") is cached; a *transient* failure throws and is
			// NOT cached, so the next sync retries it rather than pinning a false "no art".
			const art: Artwork | null = await provider.resolve(
				t.platform,
				t.parsed,
				t.identity,
			);
			cache.art[t.externalId] = {
				art,
				provider: provider.id,
				matcher: provider.matcherVersion,
				identity: identityKey(t.identity),
			};
			resolved++;
		} catch (e) {
			log(`art: ${t.parsed.displayTitle}: ${e}`);
		}
	});
	return resolved;
};
