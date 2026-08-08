// The desired-state compute (design §8) — a **pure function** of `config × scan results × detection ×
// art cache → ProviderEntry[]`, unit-testable with no host and no filesystem. The engine
// orchestrator (index.ts / cli.ts) does the I/O (scan, detect, art-probe) and hands the results here.
//
// `enumerateTitles` is factored out so the orchestrator can learn which titles need art (and warm the
// cache) BEFORE the final `computeDesired`, without re-implementing the exclude/dedupe rules.

import type { Artwork, ProviderEntry } from "@punktfunk/plugin-kit/wire";
import type { Config, GameOverride } from "@rom-manager/contract";
import type { ArtVerdict } from "../art/provider.js";
import type { MetaVerdict } from "../meta/libretro-db.js";
import { type DetectedEmulator, resolveEmulators } from "./emulators.js";
import { type EffectiveLaunch, resolveLaunch } from "./launch.js";
import { type Platform, resolvePlatforms } from "./platforms.js";
import type { Os } from "./quote.js";
import type { RomCandidate } from "./scanner.js";
import {
	dedupeKey,
	type ParsedTitle,
	parseTitle,
	pickBestRelease,
} from "./titles.js";

/** A candidate the compute rejected, with a human reason (surfaced in the UI/CLI). */
export interface Skipped {
	external_id: string;
	title: string;
	reason: string;
}

/** One enumerated title (post-exclude, post-dedupe) — the unit both art-warming and reconcile key on. */
export interface EnumeratedTitle {
	candidate: RomCandidate;
	platform: Platform;
	externalId: string;
	parsed: ParsedTitle;
	override: GameOverride | undefined;
}

/** A summary of one desired-state compute (design §8/§9 Sync page). */
export interface SyncReport {
	/** Candidates considered (post-exclude, post-dedupe). */
	considered: number;
	/** Entries produced. */
	included: number;
	skipped: Skipped[];
	/** Titles the operator explicitly excluded (per-game override) — surfaced so the UI can re-include. */
	excluded: { external_id: string; title: string }[];
	warnings: string[];
	/** Entries dropped by the hard `maxEntries` cap. */
	truncated: number;
	/** Included-entry count per platform. */
	perPlatform: Record<string, number>;
	/** True once `included >= warnEntries` (UI scale warning). */
	overWarn: boolean;
}

export interface DesiredResult {
	entries: ProviderEntry[];
	report: SyncReport;
	/**
	 * `external_id → the command line to run`, for the entries in {@link entries}.
	 *
	 * The command does NOT travel to the host with the entry any more. The host refuses
	 * `launch.kind = "command"` from a plugin outright — an executed-as-the-host-user field is the
	 * operator's own token alone — so an entry now carries `kind: "plugin"` plus its `external_id`,
	 * and the host asks us what to run at launch time (`serveUi({launch})`). This map is that
	 * answer, recomputed by the same pure pass that produced the entries so the two can never drift.
	 */
	commands: Record<string, string>;
}

/** Last path segment, for either separator — the host may be Windows and the paths are its own. */
const baseName = (p: string): string =>
	p.split(/[\\/]/).filter(Boolean).pop() ?? p;

/** Layer the effective launch: platform default ← per-platform override ← per-game override. */
const effectiveLaunch = (
	platform: Platform,
	config: Config,
	override: GameOverride | undefined,
): EffectiveLaunch => {
	const plat = config.platformLaunch[platform.id];
	const base = plat ?? platform.defaultLaunch;
	return {
		emulator: override?.emulator ?? base.emulator,
		core: override?.core ?? base.core,
		extraArgs: override?.extraArgs ?? base.extraArgs,
	};
};

/** Whether a platform has more than one root — the trigger for a root ordinal in its `external_id`s. */
const rootOrdinals = (config: Config): Map<string, Map<string, number>> => {
	const perPlatform = new Map<string, string[]>();
	for (const r of config.roots) {
		const list = perPlatform.get(r.platform) ?? [];
		if (!list.includes(r.dir)) list.push(r.dir);
		perPlatform.set(r.platform, list);
	}
	const out = new Map<string, Map<string, number>>();
	for (const [platform, dirs] of perPlatform) {
		if (dirs.length <= 1) continue; // no disambiguation needed
		out.set(platform, new Map(dirs.map((d, i) => [d, i])));
	}
	return out;
};

/**
 * The stable `external_id` for a candidate: `<platform>/<relpath>`, with a `<root-ordinal>/` segment
 * inserted only when the platform has multiple roots (design §4).
 */
const externalIdFor = (
	candidate: RomCandidate,
	ordinals: Map<string, Map<string, number>>,
): string => {
	const ord = ordinals.get(candidate.platform)?.get(candidate.rootDir);
	return ord === undefined
		? `${candidate.platform}/${candidate.relPath}`
		: `${candidate.platform}/${ord}/${candidate.relPath}`;
};

/**
 * Enumerate the titles a scan yields after excludes and optional region dedupe. Pure and cheap
 * (no launch resolution / no art) — the orchestrator calls this to know what art to warm.
 */
export const enumerateTitles = (
	config: Config,
	scan: RomCandidate[],
): {
	survivors: EnumeratedTitle[];
	skipped: Skipped[];
	excluded: { external_id: string; title: string }[];
} => {
	const platforms = resolvePlatforms(config.platforms);
	const ordinals = rootOrdinals(config);
	const skipped: Skipped[] = [];
	const excluded: { external_id: string; title: string }[] = [];

	// 1) Prepare: external_id, parsed title, resolve platform, drop excluded.
	const prepared: EnumeratedTitle[] = [];
	for (const candidate of scan) {
		const externalId = externalIdFor(candidate, ordinals);
		const parsed = parseTitle(candidate.stem);
		const platform = platforms.get(candidate.platform);
		if (!platform) {
			skipped.push({
				external_id: externalId,
				title: parsed.displayTitle,
				reason: `unknown platform "${candidate.platform}"`,
			});
			continue;
		}
		const override = config.gameOverrides[externalId];
		if (override?.exclude) {
			// Surfaced (not silent) so the Games UI can list and re-include it.
			excluded.push({
				external_id: externalId,
				title: override.title ?? parsed.displayTitle,
			});
			continue;
		}
		prepared.push({ candidate, platform, externalId, parsed, override });
	}

	// 2) Optional region dedupe (per platform, opt-in).
	const dedupeSet = new Set(config.sync.dedupeRegions);
	const survivors: EnumeratedTitle[] = [];
	const byGroup = new Map<string, EnumeratedTitle[]>();
	for (const p of prepared) {
		if (!dedupeSet.has(p.platform.id)) {
			survivors.push(p);
			continue;
		}
		const key = `${p.platform.id} ${dedupeKey(p.parsed)}`;
		const list = byGroup.get(key) ?? [];
		list.push(p);
		byGroup.set(key, list);
	}
	for (const group of byGroup.values()) {
		const best = pickBestRelease(group, config.sync.regionPriority);
		survivors.push(best);
		for (const p of group) {
			if (p !== best) {
				skipped.push({
					external_id: p.externalId,
					title: p.parsed.displayTitle,
					reason: "deduped (another region preferred)",
				});
			}
		}
	}

	return { survivors, skipped, excluded };
};

/** Merge cached art with a per-game portrait override; `undefined` if there is nothing to attach. */
const resolveArtwork = (
	verdict: ArtVerdict | undefined,
	override: GameOverride | undefined,
): Artwork | undefined => {
	const base = verdict?.art ?? undefined;
	if (!override?.art) return base ?? undefined;
	return { ...(base ?? {}), portrait: override.art };
};

/**
 * Compute the desired provider entries. Deterministic: entries are emitted in `external_id` order, so
 * the `maxEntries` truncation is stable across runs.
 */
export const computeDesired = (params: {
	config: Config;
	scan: RomCandidate[];
	detected: DetectedEmulator[];
	art: Record<string, ArtVerdict>;
	/** Cached libretro-database verdicts by `external_id` (see `meta/libretro-db.ts`). */
	meta: Record<string, MetaVerdict>;
	os: Os;
}): DesiredResult => {
	const { config, scan, detected, art, meta, os } = params;
	const defs = resolveEmulators(config.emulators);
	const detectedMap = new Map<string, DetectedEmulator>(
		detected.map((d) => [d.id, d]),
	);

	const { survivors, skipped, excluded } = enumerateTitles(config, scan);
	const warnings: string[] = [];

	const entries: ProviderEntry[] = [];
	const commands: Record<string, string> = {};
	const perPlatform: Record<string, number> = {};
	// `prep` is the OTHER field the host refuses from a plugin (it is a command run as the host
	// user), and one of them anywhere in the payload refuses the entire reconcile — so honouring
	// this option would cost the operator their whole library rather than one feature. Say so once,
	// here, where the warning rides the sync report the UI already renders.
	if (config.sync.closeOnEnd) {
		warnings.push(
			"sync.closeOnEnd is ignored: closing the emulator at stream end needs a `prep` command, " +
				"which only the operator's admin token may publish. Entries are synced without it.",
		);
	}
	for (const p of survivors) {
		const launch = effectiveLaunch(p.platform, config, p.override);
		const resolution = resolveLaunch({
			platform: p.platform,
			candidate: p.candidate,
			launch,
			detected: detectedMap,
			defs,
			os,
		});
		const title = p.override?.title ?? p.parsed.displayTitle;
		if (!resolution.ok) {
			skipped.push({
				external_id: p.externalId,
				title,
				reason: resolution.reason,
			});
			continue;
		}
		for (const w of resolution.warnings) warnings.push(`${title}: ${w}`);

		// Built mutable, collected as the (readonly) wire type.
		const entry: {
			-readonly [K in keyof ProviderEntry]: ProviderEntry[K];
		} = {
			external_id: p.externalId,
			title,
			// The entry names itself and nothing executable; the host asks us for the command at
			// launch time (see `DesiredResult.commands`). `kind: "command"` here is refused by the
			// host for the whole reconcile, not just this entry — it is the operator's field alone.
			launch: { kind: "plugin", value: p.externalId },
			// Library metadata (host GameMeta, flat on the wire): the two fields a ROM
			// scan actually knows. Platform drives the console's badge + `?platform=`
			// filter; region comes verbatim from the No-Intro tags ("USA, Europe").
			platform: p.platform.shortName ?? p.platform.name,
		};
		if (p.parsed.regions.length > 0) {
			entry.region = p.parsed.regions.join(", ");
		}

		// The rest of the host's flattened GameMeta, from libretro-database. Absent for platforms it
		// has no catalogue for (every folder-shaped system, GameCube, Saturn) — those entries still
		// carry platform, region and the detect hints below.
		const titleMeta = meta[p.externalId]?.meta;
		if (titleMeta?.developer) entry.developer = titleMeta.developer;
		if (titleMeta?.publisher) entry.publisher = titleMeta.publisher;
		if (titleMeta?.genres && titleMeta.genres.length > 0) {
			entry.genres = titleMeta.genres;
		}
		if (titleMeta?.release_year !== undefined) {
			entry.release_year = titleMeta.release_year;
		}
		if (titleMeta?.players !== undefined) entry.players = titleMeta.players;

		// How the host recognizes the running game after our command hands off. This is not
		// decoration: the dominant launch shape here is `flatpak run <emulator>`, where the child the
		// host spawns is a wrapper that exits, and without a hint the host has nothing left to watch
		// — so "end the session when the game exits" and "end the game when the session ends" both
		// go quiet. For a ROM the playing process IS the emulator, so its binary is the signal.
		const emu = detectedMap.get(launch.emulator);
		const detect: {
			install_dir?: string;
			exe?: string;
			process_name?: string;
		} = { install_dir: p.candidate.gameDir };
		if (emu?.exePath) {
			detect.exe = emu.exePath;
			detect.process_name = baseName(emu.exePath);
		}
		entry.detect = detect;

		const artwork = resolveArtwork(art[p.externalId], p.override);
		if (artwork && Object.keys(artwork).length > 0) entry.art = artwork;

		entries.push(entry);
		commands[p.externalId] = resolution.value;
		perPlatform[p.platform.id] = (perPlatform[p.platform.id] ?? 0) + 1;
	}

	// Deterministic order + scale guard.
	entries.sort((a, b) => a.external_id.localeCompare(b.external_id));
	let truncated = 0;
	if (entries.length > config.sync.maxEntries) {
		truncated = entries.length - config.sync.maxEntries;
		entries.length = config.sync.maxEntries;
		warnings.push(
			`entry count ${truncated + config.sync.maxEntries} exceeds maxEntries=${config.sync.maxEntries}; ${truncated} dropped`,
		);
	}

	// Keep the two in lockstep past the cap: a command for a tile the host was never given would be
	// an answer to a question it can never ask.
	const kept = new Set(entries.map((e) => e.external_id));
	for (const id of Object.keys(commands)) {
		if (!kept.has(id)) delete commands[id];
	}

	return {
		entries,
		commands,
		report: {
			considered: survivors.length,
			included: entries.length,
			skipped,
			excluded,
			warnings,
			truncated,
			perPlatform,
			overWarn: entries.length >= config.sync.warnEntries,
		},
	};
};
