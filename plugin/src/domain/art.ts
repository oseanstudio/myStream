// Cover art. Playnite stores art as local files on the host (it passes a remote `http`
// reference through verbatim). Three delivery modes — see `ArtOptions` in the contract:
//  - `host` (default): emit the reference AS-IS; the host serves local paths through its
//    art proxy (`/library/art/…`), so the reconcile payload carries no image bytes and
//    scales to any library size.
//  - `dataurl`: inline the cover as a size-capped `data:` URL (self-contained, but only fit
//    for small libraries — a big one blows past the host's reconcile body limit).
//  - `off`: no art at all.
//
// This module also owns the ALLOW-LIST for the plugin's own `/api/art` proxy: the SPA can't
// load `C:\…\cover.jpg`, so it asks the plugin for those bytes — and the plugin only ever
// serves a path that the current export actually references (`artPaths`).

import * as fs from "node:fs";
import * as path from "node:path";
import type {
	ArtOptions,
	ExportedGame,
	LibraryExport,
} from "@playnite/contract";
import type { Artwork } from "@punktfunk/plugin-kit/wire";

const MIME: Record<string, string> = {
	".jpg": "image/jpeg",
	".jpeg": "image/jpeg",
	".png": "image/png",
	".webp": "image/webp",
	".gif": "image/gif",
	".bmp": "image/bmp",
	".ico": "image/x-icon",
	".tga": "image/x-tga",
};

/** The content type for a local art file, or null for an extension we don't serve. */
export const mimeFor = (file: string): string | null =>
	MIME[path.extname(file).toLowerCase()] ?? null;

/** True for a reference the browser/host can already fetch without our help. */
export const isRemote = (reference: string): boolean =>
	/^(https?:|data:)/i.test(reference);

/** Read a local image file into a `data:` URL, or null if missing, oversized, or an
 *  unknown type. */
export const fileToDataUrl = (
	file: string | null,
	maxBytes: number,
): string | null => {
	if (!file) return null;
	if (isRemote(file)) return file; // already inline-able
	const mime = mimeFor(file);
	if (!mime) return null;
	try {
		const st = fs.statSync(file);
		if (!st.isFile() || st.size === 0 || st.size > maxBytes) return null;
		return `data:${mime};base64,${fs.readFileSync(file).toString("base64")}`;
	} catch {
		return null;
	}
};

/** Build the artwork block for a game per the art config. `undefined` when there is none. */
export const buildArtwork = (
	game: ExportedGame,
	art: ArtOptions,
): Artwork | undefined => {
	if (art.mode === "off") return undefined;
	// `host` mode: emit the references verbatim (the exporter only sets one when the file
	// exists). The host serves the bytes, so the payload stays tiny at any library size.
	// `dataurl` mode: inline (size-capped).
	const [portrait, background] =
		art.mode === "host"
			? [game.cover, art.includeBackground ? game.background : null]
			: [
					fileToDataUrl(game.cover, art.maxBytes),
					art.includeBackground
						? fileToDataUrl(game.background, art.maxBytes)
						: null,
				];
	if (!portrait && !background) return undefined;
	// `Artwork` keys are optionalKey — omit them, never set them to undefined.
	return {
		...(portrait ? { portrait } : {}),
		...(background ? { hero: background } : {}),
	} satisfies Artwork;
};

/**
 * Every LOCAL art path the export references — the allow-list the `/api/art` proxy serves
 * from. Remote references are excluded (the browser loads those itself), so the proxy can
 * never be talked into reading a file Playnite didn't hand us.
 */
export const artPaths = (exp: LibraryExport): ReadonlySet<string> => {
	const out = new Set<string>();
	for (const game of exp.games) {
		for (const ref of [game.cover, game.background, game.icon]) {
			if (ref && !isRemote(ref) && mimeFor(ref) !== null) out.add(ref);
		}
	}
	return out;
};
