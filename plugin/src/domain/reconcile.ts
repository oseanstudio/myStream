// The desired-state compute (design §8) — a **pure function** of `config × scan results × detection →
// ProviderEntry[]`, unit-testable with no host and no filesystem. The engine orchestrator (index.ts /
// cli.ts) does the I/O (scan, detect) and hands the results here.

import { AgeRating, type ProviderEntry } from "@punktfunk/plugin-kit/wire";
import type { Config, GameOverride, Platform } from "@rom-manager/contract";
import { Schema } from "effect";
import type { DetectedEmulator } from "./emulators.js";
import { type EffectiveLaunch, resolveLaunch } from "./launch.js";
import { idSpelling, type Registry } from "./registry.js";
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

/** One enumerated title (post-exclude, post-dedupe). */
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
	/** One sentence each; a warning several titles share is one, with their number. */
	warnings: string[];
	/** Entries dropped by the hard `maxEntries` cap; `included` is then that cap. */
	truncated: number;
	/** Included-entry count per platform. */
	perPlatform: Record<string, number>;
	/** True once `included >= warnEntries` (UI scale warning). */
	overWarn: boolean;
}

export interface DesiredResult {
	entries: ProviderEntry[];
	report: SyncReport;
	/** Registry emulators some title launches with and no copy provides, for the host to install. */
	missing: string[];
	/** libretro cores titles launch with that the detected RetroArch lacks. */
	missingCores: string[];
	/** Local titles a RomM server lists too: our external id → RomM's, and the folder on disk. */
	links: Record<string, { remote: string; dir: string }>;
	/** Each listed or skipped title's system and folder, by external id. */
	titles: Record<string, { platform: string; dir: string; source: string }>;
	/** Folders the entries launch from: each title's root and each custom program's folder. Sorted. */
	folders: string[];
}

/** Whether a name is a rating the kit lists. The host drops any other name too. */
const isRating = Schema.is(AgeRating);

/** Last path segment, for either separator — the host may be Windows and the paths are its own. */
const baseName = (p: string): string =>
	p.split(/[\\/]/).filter(Boolean).pop() ?? p;

/** All but the last path segment, for either separator. */
const dirName = (p: string): string => p.replace(/[\\/][^\\/]*$/, "");

/** Layer the effective launch: platform default ← per-platform override ← per-game override. */
export const effectiveLaunch = (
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
		if (!r.platform) continue;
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
 * inserted only when the platform has multiple roots. A platform ROM Manager once called otherwise
 * keeps that spelling (`ps1/…`), so a title keeps its host id, stats and art.
 */
const externalIdFor = (
	candidate: RomCandidate,
	ordinals: Map<string, Map<string, number>>,
): string => {
	const ord = ordinals.get(candidate.platform)?.get(candidate.rootDir);
	const id = idSpelling(candidate.platform);
	return ord === undefined
		? `${id}/${candidate.relPath}`
		: `${id}/${ord}/${candidate.relPath}`;
};

/** Enumerate the titles a scan yields after excludes, disc sets and optional region dedupe. Pure. */
export const enumerateTitles = (
	config: Config,
	scan: RomCandidate[],
	registry: Registry,
): {
	survivors: EnumeratedTitle[];
	skipped: Skipped[];
	excluded: { external_id: string; title: string }[];
} => {
	const platforms = registry.platforms;
	const ordinals = rootOrdinals(config);
	const skipped: Skipped[] = [];
	const excluded: { external_id: string; title: string }[] = [];

	// 1) Prepare: external_id, parsed title, resolve platform, drop excluded.
	const prepared: EnumeratedTitle[] = [];
	for (const candidate of scan) {
		const externalId =
			candidate.remote?.externalId ?? externalIdFor(candidate, ordinals);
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

	// 2) One entry per disc set: `(Disc 2)` beside `(Disc 1)` in the same folder is the same game.
	const discOf = (p: EnumeratedTitle): number | undefined => {
		if (p.candidate.remote) return undefined;
		const tag = p.parsed.tags.find((t) => /^disc \d+$/i.test(t));
		return tag === undefined ? undefined : Number(tag.slice(5));
	};
	const setKey = (p: EnumeratedTitle): string =>
		`${p.platform.id}\0${p.candidate.gameDir}\0${p.parsed.displayTitle}`;
	const firstDisc = new Map<string, number>();
	for (const p of prepared) {
		const disc = discOf(p);
		if (disc === undefined) continue;
		firstDisc.set(setKey(p), Math.min(disc, firstDisc.get(setKey(p)) ?? disc));
	}
	const games = prepared.filter((p) => {
		const disc = discOf(p);
		if (disc === undefined || disc === firstDisc.get(setKey(p))) return true;
		skipped.push({
			external_id: p.externalId,
			title: p.parsed.displayTitle,
			reason: "another disc of the same game",
		});
		return false;
	});

	// 3) Optional region dedupe (per platform, opt-in).
	const dedupeSet = new Set(config.sync.dedupeRegions);
	const survivors: EnumeratedTitle[] = [];
	const byGroup = new Map<string, EnumeratedTitle[]>();
	for (const p of games) {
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

/**
 * What an Art & Metadata source matches this title on: Libretro by the file's No-Intro name, and a
 * SteamGridDB game the operator picked here before covers moved out of this plugin.
 */
const matchIds = (p: EnumeratedTitle): Record<string, string> => {
	const ids: Record<string, string> = {};
	if (p.platform.libretroSystem) {
		ids.libretro = `${p.platform.libretroSystem}/${p.parsed.noIntroName}`;
	}
	const sgdb = /^steamgriddb:(\d+)$/.exec(p.override?.artGameId ?? "")?.[1];
	if (sgdb) ids.sgdb = sgdb;
	return ids;
};

/**
 * Compute the desired provider entries. Deterministic: entries are emitted in `external_id` order, so
 * the `maxEntries` truncation is stable across runs.
 */
export const computeDesired = (params: {
	config: Config;
	scan: RomCandidate[];
	detected: DetectedEmulator[];
	registry: Registry;
	/** Titles a source dropped before the scan (a RomM system nothing here plays), for the report. */
	skipped?: Skipped[];
	/** What a source has to say about its list, for the report. */
	warnings?: ReadonlyArray<string>;
}): DesiredResult => {
	const { config, scan, detected, registry } = params;
	const custom = new Map((config.emulators ?? []).map((e) => [e.id, e]));
	const detectedMap = new Map<string, DetectedEmulator>(
		detected.map((d) => [d.id, d]),
	);

	const { survivors, skipped, excluded } = enumerateTitles(
		config,
		scan,
		registry,
	);
	skipped.unshift(...(params.skipped ?? []));
	/** Each launch warning, with the first title it is about and how many share it. */
	const warned = new Map<string, { title: string; games: number }>();

	const entries: ProviderEntry[] = [];
	const perPlatform: Record<string, number> = {};
	// `prep` is the OTHER field the host refuses from a plugin (it is a command run as the host
	// user), and one of them anywhere in the payload refuses the entire reconcile — so honouring
	// this option would cost the operator their whole library rather than one feature. Say so once,
	// here, where the warning rides the sync report the UI already renders.
	const missing = new Set<string>();
	const missingCores = new Set<string>();
	for (const p of survivors) {
		const launch = effectiveLaunch(p.platform, config, p.override);
		const emu = registry.emulators.get(launch.emulator);
		if (!detectedMap.has(launch.emulator) && emu?.offered) {
			missing.add(launch.emulator);
		}
		const ra = detectedMap.get(launch.emulator);
		if (
			ra?.id === "retroarch" &&
			launch.core &&
			ra.cores &&
			!ra.cores.includes(launch.core)
		) {
			missingCores.add(launch.core);
		}
		const resolution = resolveLaunch({
			platform: p.platform,
			candidate: p.candidate,
			launch,
			detected: detectedMap,
			archives: (id) => registry.emulators.get(id)?.archives === true,
			custom,
			catalog: (id) => registry.emulators.has(id),
		});
		const remote = p.candidate.remote;
		const title = p.override?.title ?? remote?.title ?? p.parsed.displayTitle;
		if (!resolution.ok) {
			skipped.push({
				external_id: p.externalId,
				title,
				reason: resolution.reason,
			});
			continue;
		}
		for (const w of resolution.warnings) {
			const seen = warned.get(w);
			if (seen) seen.games++;
			else warned.set(w, { title, games: 1 });
		}

		// Built mutable, collected as the (readonly) wire type.
		const entry: {
			-readonly [K in keyof ProviderEntry]: ProviderEntry[K];
		} = {
			external_id: p.externalId,
			title,
			// The entry names an emulator and a game (or the `custom` template); the host checks
			// each value and builds the argv. No command line exists on our side.
			launch: {
				kind: resolution.plan.kind,
				value: resolution.plan.value,
				args: [...resolution.plan.args],
			},
			// Library metadata (host GameMeta, flat on the wire): the two fields a ROM
			// scan actually knows. Platform drives the console's badge + `?platform=`
			// filter; region comes verbatim from the No-Intro tags ("USA, Europe").
			platform: p.platform.shortName ?? p.platform.name,
		};
		if (remote?.region) {
			entry.region = remote.region;
		} else if (p.parsed.regions.length > 0) {
			entry.region = p.parsed.regions.join(", ");
		}
		if (remote?.install) entry.install = remote.install;
		// A remote library knows what a file name cannot; the host's sources match on the ids.
		if (remote?.description) entry.description = remote.description;
		if (remote?.developer) entry.developer = remote.developer;
		if (remote?.publisher) entry.publisher = remote.publisher;
		if (remote?.releaseYear) entry.release_year = remote.releaseYear;
		if (remote?.genres) entry.genres = [...remote.genres];
		if (remote?.players) entry.players = remote.players;
		// A host that knows no ratings ignores them.
		const ages = remote?.ageRatings?.filter(isRating);
		if (ages?.length) entry.age_ratings = ages;

		const ids = { ...matchIds(p), ...remote?.ids };
		if (Object.keys(ids).length > 0) entry.ids = ids;

		// How the host recognizes the running game after our command hands off. This is not
		// decoration: the dominant launch shape here is `flatpak run <emulator>`, where the child the
		// host spawns is a wrapper that exits, and without a hint the host has nothing left to watch
		// — so "end the session when the game exits" and "end the game when the session ends" both
		// go quiet. For a ROM the playing process IS the emulator, so its binary is the signal.
		const copy = detectedMap.get(launch.emulator);
		const detect: {
			install_dir?: string;
			exe?: string;
			process_name?: string;
		} = { install_dir: p.candidate.gameDir };
		if (copy && !copy.exe.startsWith("flatpak run ")) {
			detect.exe = copy.exe;
			detect.process_name = baseName(copy.exe);
		}
		entry.detect = detect;

		// A cover pasted in by hand stays this entry's own; a remote library's art comes next;
		// sources fill everything else.
		if (p.override?.art) entry.art = { portrait: p.override.art };
		else if (remote?.art) entry.art = { ...remote.art };

		entries.push(entry);
		perPlatform[p.platform.id] = (perPlatform[p.platform.id] ?? 0) + 1;
	}

	// Deterministic order + scale guard.
	entries.sort((a, b) => a.external_id.localeCompare(b.external_id));
	let truncated = 0;
	if (entries.length > config.sync.maxEntries) {
		truncated = entries.length - config.sync.maxEntries;
		entries.length = config.sync.maxEntries;
	}

	// Keep the two in lockstep past the cap: a command for a tile the host was never given would be
	// an answer to a question it can never ask.
	const kept = new Set(entries.map((e) => e.external_id));
	const titles: DesiredResult["titles"] = {};
	for (const p of survivors) {
		titles[p.externalId] = {
			platform: p.platform.id,
			dir: p.candidate.gameDir,
			source: p.candidate.remote
				? (p.externalId.split("/")[1] ?? "")
				: p.candidate.rootDir,
		};
	}
	const links: Record<string, { remote: string; dir: string }> = {};
	const folders = new Set<string>();
	for (const e of entries) {
		const exe = e.launch?.args?.find((a) => a.name === "exe")?.value;
		if (exe) folders.add(dirName(exe));
	}
	for (const p of survivors) {
		if (!kept.has(p.externalId)) continue;
		folders.add(p.candidate.rootDir);
		if (p.candidate.linked) {
			links[p.externalId] = {
				remote: p.candidate.linked.externalId,
				dir: p.candidate.gameDir,
			};
		}
	}

	return {
		entries,
		links,
		titles,
		folders: [...folders].sort(),
		missing: [...missing].sort(),
		missingCores: [...missingCores].sort(),
		report: {
			considered: survivors.length,
			included: entries.length,
			skipped,
			excluded,
			warnings: [
				...(params.warnings ?? []),
				...[...warned].map(
					([w, x]) => `${x.games > 1 ? `${x.games} games` : x.title} — ${w}`,
				),
			],
			truncated,
			perPlatform,
			overWarn: entries.length >= config.sync.warnEntries,
		},
	};
};
