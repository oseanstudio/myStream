// RomM ROMs as scan candidates: each becomes what the scanner would have produced had the files
// been on disk, plus a `remote` block with RomM's identity, name, ids and art. The reconcile then
// treats it like any local title, and the launch hold fetches the files the first time.
import * as path from "node:path";
import type { Skipped } from "@rom-manager/contract";
import type { Registry } from "../registry.js";
import type { RemoteTitle, RomCandidate } from "../scanner.js";
import type { Rom } from "./client.js";
import { isComplete, type Layout, layoutOf, type Sizes } from "./layout.js";

const ARCHIVE_EXTS = new Set([".zip", ".7z"]);

/** `romm/<server key>/<rom id>` — one namespace per server, stable across rescans. */
export const externalIdFor = (serverKey: string, romId: number): string =>
	`romm/${serverKey}/${romId}`;

/** The rom id in one of our external ids, or `undefined` for any other entry. */
export const romIdOf = (
	externalId: string,
): { serverKey: string; romId: number } | undefined => {
	const m = /^romm\/([^/]+)\/(\d+)$/.exec(externalId);
	return m?.[1] && m[2] ? { serverKey: m[1], romId: Number(m[2]) } : undefined;
};

export const title = (rom: Rom): string =>
	rom.name?.trim() || rom.fs_name_no_ext || rom.fs_name;

/** `"1-4"` → 4: the most players RomM lists. */
export const players = (
	count: string | null | undefined,
): number | undefined => {
	const most = Math.max(0, ...(count?.match(/\d+/g) ?? []).map(Number));
	return most > 0 ? most : undefined;
};

/** A RomM asset path or an http(s) URL as something the host can fetch. */
export const assetUrl = (
	base: string,
	value: string | null | undefined,
): string | undefined => {
	if (!value) return undefined;
	if (value.startsWith("/")) return `${base}${value}`;
	return /^https?:\/\//.test(value) ? value : undefined;
};

/** RomM's cover: its own copy first, then the provider's. */
export const coverUrl = (base: string, rom: Rom): string | undefined =>
	assetUrl(base, rom.path_cover_large) ?? assetUrl(base, rom.url_cover);

export interface RommCandidates {
	candidates: RomCandidate[];
	skipped: Skipped[];
}

/** Arcade set platforms that RomM 5.5 lists apart; RomM 5.4 listed each of them as `arcade`. */
const ARCADE_SETS: ReadonlySet<string> = new Set([
	"mame",
	"mame-advmame",
	"fbneo",
	"fba",
]);

/** The registry platform of a RomM slug: by the slug, its folder, then `arcade` for a set. */
export const platformOfSlug = (
	registry: Registry,
	slug: string,
	folder: string,
) =>
	registry.find(slug) ??
	registry.find(folder) ??
	(ARCADE_SETS.has(slug) ? registry.find("arcade") : undefined);

/** The registry platform a RomM title is on. */
export const platformOfRom = (registry: Registry, rom: Rom) =>
	platformOfSlug(registry, rom.platform_slug, rom.platform_fs_slug);

/**
 * Every ROM of a server as a candidate. A ROM on a system the registry lacks, one RomM lost from
 * its disk, or one whose file names are unsafe is reported, not listed. `sizes` are the files in
 * the download folder.
 */
export const rommCandidates = (params: {
	roms: ReadonlyArray<Rom>;
	base: string;
	serverKey: string;
	root: string;
	registry: Registry;
	sizes: Sizes;
}): RommCandidates => {
	const { roms, base, serverKey, root, registry, sizes } = params;
	const candidates: RomCandidate[] = [];
	const skipped: Skipped[] = [];
	for (const rom of roms) {
		const externalId = externalIdFor(serverKey, rom.id);
		const name = title(rom);
		const platform = platformOfRom(registry, rom);
		if (!platform) {
			skipped.push({
				external_id: externalId,
				title: name,
				reason: `RomM platform "${rom.platform_slug}" has no emulator here`,
			});
			continue;
		}
		if (rom.missing_from_fs) {
			skipped.push({
				external_id: externalId,
				title: name,
				reason: "RomM lists it but no longer has its files",
			});
			continue;
		}
		if (rom.fs_size_bytes === 0) {
			skipped.push({
				external_id: externalId,
				title: name,
				reason: "RomM has only an empty file or folder for it",
			});
			continue;
		}
		const layout = layoutOf(rom, root, platform.folder?.markers);
		if (!layout) {
			skipped.push({
				external_id: externalId,
				title: name,
				reason: "its file names aren't safe to write",
			});
			continue;
		}
		const target = path.join(layout.dir, layout.target);
		const ext = path.extname(layout.target).toLowerCase();
		// On a folder-shaped system, what the marker does not find and no extension accepts
		// is nothing an emulator boots: a folder of DLC or an update, or a lone installer
		// (`.pkg`). A folder listed without its files keeps its chance until the launch.
		if (
			platform.folder &&
			!layout.byMarker &&
			!platform.extensions.includes(ext) &&
			((rom.files?.length ?? 0) > 0 || ext !== "")
		) {
			skipped.push({
				external_id: externalId,
				title: name,
				reason:
					(rom.files?.length ?? 0) > 0
						? "no game file in this folder — a DLC or an update"
						: `${ext} is not a file this platform's emulator opens`,
			});
			continue;
		}
		const meta = rom.metadatum ?? undefined;
		const year = meta?.first_release_date
			? new Date(meta.first_release_date).getUTCFullYear()
			: undefined;
		const ids: Record<string, string> = {};
		if (rom.igdb_id) ids.igdb = String(rom.igdb_id);
		if (rom.sgdb_id) ids.sgdb = String(rom.sgdb_id);
		const portrait = coverUrl(base, rom);
		const hero = assetUrl(base, rom.merged_screenshots?.[0]);
		candidates.push({
			platform: platform.id,
			rootDir: root,
			absPath: platform.folder?.launch === "folder" ? layout.dir : target,
			relPath: `${rom.platform_fs_slug}/${rom.id}/${layout.target}`,
			ext,
			stem: rom.fs_name_no_ext ?? rom.fs_name.replace(/\.[^.]+$/, ""),
			isArchive: ARCHIVE_EXTS.has(ext),
			isFolder: platform.folder !== undefined,
			gameDir: layout.dir,
			remote: {
				externalId,
				title: name,
				...(Object.keys(ids).length > 0 ? { ids } : {}),
				...(rom.summary ? { description: rom.summary } : {}),
				...(meta?.developers?.length
					? { developer: meta.developers.join(", ") }
					: {}),
				...(meta?.publishers?.length
					? { publisher: meta.publishers.join(", ") }
					: {}),
				...(year ? { releaseYear: year } : {}),
				...(meta?.genres?.length ? { genres: [...meta.genres] } : {}),
				...(players(meta?.player_count)
					? { players: players(meta?.player_count) }
					: {}),
				...(rom.age_ratings?.length
					? { ageRatings: [...rom.age_ratings] }
					: {}),
				...(rom.regions?.[0] ? { region: rom.regions[0] } : {}),
				...(portrait || hero
					? {
							art: {
								...(portrait ? { portrait } : {}),
								...(hero ? { hero } : {}),
							},
						}
					: {}),
				install: installOf(layout, rom, root, sizes),
			},
		});
	}
	return { candidates, skipped };
};

/** Installed once every file is in the download folder at its full size. */
const installOf = (
	layout: Layout,
	rom: Rom,
	root: string,
	sizes: Sizes,
): NonNullable<RemoteTitle["install"]> => {
	const size =
		layout.files.reduce((n, f) => n + Math.max(0, f.size), 0) ||
		(rom.fs_size_bytes ?? 0);
	return {
		state: isComplete(layout, sizes) ? "installed" : "missing",
		...(size > 0 ? { size_bytes: size } : {}),
		target: root,
	};
};
