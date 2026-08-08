// The production side of the metadata source: a disk-cached fetcher for libretro-database's
// attribute files. Kept out of `meta/libretro-db.ts` so that module stays a pure, testable parser
// with its fetcher injected.

import * as fs from "node:fs";
import * as nodePath from "node:path";
import { type DatFetcher, datUrl } from "../meta/libretro-db.js";

/** How long a cached dat is served without re-checking upstream. These files change rarely. */
const DEFAULT_TTL_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * A {@link DatFetcher} backed by `<dir>/<attribute>/<system>.dat`.
 *
 * Three behaviours worth stating, because each one is the difference between "metadata works" and
 * "metadata silently stops working":
 *
 * * **Fresh cache short-circuits the network** — a sync of a large library must not re-download the
 *   same five files every poll interval.
 * * **A 404 is a definitive `null`**, not an error: most systems simply have no dat (every
 *   folder-shaped platform, GameCube, Saturn…), and treating that as a failure would retry forever.
 * * **Any other failure falls back to a STALE cached copy.** A host that boots without a network
 *   keeps the metadata it already had, rather than publishing a library that lost half its fields.
 */
export const makeDatFetcher = (
	dir: string,
	fetchImpl: typeof fetch = fetch,
	ttlMs: number = DEFAULT_TTL_MS,
): DatFetcher => {
	return async (attr, system) => {
		const file = nodePath.join(dir, attr, `${system}.dat`);
		try {
			const stat = fs.statSync(file);
			if (Date.now() - stat.mtimeMs < ttlMs) {
				return fs.readFileSync(file, "utf8");
			}
		} catch {
			// Not cached yet — fall through to the network.
		}
		try {
			const res = await fetchImpl(datUrl(attr, system));
			if (res.status === 404) return null;
			if (!res.ok) throw new Error(`HTTP ${res.status}`);
			const text = await res.text();
			fs.mkdirSync(nodePath.dirname(file), { recursive: true });
			fs.writeFileSync(file, text);
			return text;
		} catch {
			try {
				return fs.readFileSync(file, "utf8");
			} catch {
				return null;
			}
		}
	};
};
