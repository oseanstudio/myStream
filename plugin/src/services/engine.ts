// RomSync — the plugin's engine service: wires the pure domain (scan → compute) into the kit's
// generic SyncEngine (poll/watch/debounce/coalesce/fingerprint) and the ProviderClient reconcile.
// What an emulator is, plays and needs comes from the host's registry; which copies exist, from
// the host's detection. Covers and details come from the host's Art & Metadata sources.

import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as nodePath from "node:path";
import {
	type AccessRequestOutcome,
	type FolderFs,
	folderFor,
	HostClient,
	HostRequestError,
	type LastSync,
	localFolder,
	makeSyncEngine,
	ProviderClient,
	requestAccess,
	type SyncEngine,
	unreachable,
} from "@punktfunk/plugin-kit";
import type { ProviderEntry } from "@punktfunk/plugin-kit/wire";
import {
	type Config,
	type DetectedEmulator,
	type EngineStatus,
	type RegistryPayload,
	resolveConfig,
	type SyncReport,
} from "@rom-manager/contract";
import {
	Cause,
	Context,
	Duration,
	Effect,
	Layer,
	type Scope,
	Stream,
} from "effect";
import { currentOs } from "../domain/quote.js";
import { computeDesired, effectiveLaunch } from "../domain/reconcile.js";
import { makeRegistry, type Registry } from "../domain/registry.js";
import {
	inside,
	libraryFolders,
	listedOnly,
	platformOfFolder,
	systemRoots,
	withCommonLibraries,
} from "../domain/romm/library.js";
import { type DirEnt, realScanFs, type ScanFs } from "../domain/scanner.js";
import { type Cache, RomCache } from "./cache.js";
import { RomConfig } from "./config.js";
import { holderOf, listFolders, type Unread } from "./folders.js";
import { makeHostEmulators } from "./host.js";
import { hostIdsOf, localIdsOf, scanRomm } from "./romm.js";

export const PROVIDER_ID = "rom-manager";

/** The host turned a request down only because a list was full: ask again on the next sync. */
export const overLimit = (outcome: string) =>
	outcome.startsWith("refused:") && outcome.endsWith("_limit");

/** Why a sync didn't reach the library, for the page: `games` were sent. */
export const syncFailure = (e: unknown, games?: number): string => {
	const cause = e instanceof HostRequestError ? e.cause : e;
	if ((cause as { status?: unknown } | null)?.status === 413) {
		return `The library didn't sync — ${games} games are more than this host takes at once. Update Punktfunk on the host, or lower sync.maxEntries in the config file.`;
	}
	const why = cause instanceof Error ? cause.message : String(cause);
	return `The library didn't sync — ${why.replace(/\.$/, "")}. Your games stay as they were until a sync gets through.`;
};

export interface Computed {
	readonly entries: ReadonlyArray<ProviderEntry>;
	readonly report: SyncReport;
	readonly titles: Readonly<
		Record<string, { platform: string; dir: string; source: string }>
	>;
}

/** A title's add-on files on disk, found beside a folder game (`update/`, `dlc/`). */
export type LocalAddons = Partial<
	Record<"update" | "dlc", ReadonlyArray<string>>
>;

export interface RomSyncService {
	readonly engine: SyncEngine<SyncReport>;
	/** The last compute's entries, report and titles; a compute when there is none yet. */
	readonly preview: Effect.Effect<Computed, unknown>;
	/** Why the last sync didn't reach the library; `undefined` once one did. */
	readonly failure: Effect.Effect<string | undefined>;
	/** The host's answer for each folder this plugin asked to reach, by folder as configured. */
	readonly access: Effect.Effect<Record<string, string>>;
	/** The way to a path under a configured folder: the host's for a network folder. */
	readonly folderOf: (path: string) => FolderFs;
	/** Folders the last scan couldn't read, listing what they listed before. */
	readonly unread: Effect.Effect<Record<string, Unread>>;
	/** The host's registry, with each platform's default on this host. */
	readonly registry: Effect.Effect<Registry, unknown>;
	/** The copies the host has, fresh. */
	readonly detected: Effect.Effect<ReadonlyArray<DetectedEmulator>>;
	/** The host's answer per emulator the library lacks and this plugin asked it to install. */
	readonly requests: Effect.Effect<Record<string, string>>;
	/** The host decided on a request: the next sync asks for each answer again. */
	readonly forgetAnswers: () => void;
	/** The emulator a title launches with now. */
	readonly emulatorOf: (
		externalId: string,
		platform: string,
	) => Effect.Effect<string | undefined>;
	readonly status: Effect.Effect<EngineStatus>;
	/** The SSE feed: a full EngineStatus on every engine transition. */
	readonly statusChanges: Stream.Stream<EngineStatus>;
}

export class RomSync extends Context.Service<RomSync, RomSyncService>()(
	"rom-manager/RomSync",
) {
	static readonly layer: Layer.Layer<
		RomSync,
		never,
		RomConfig | RomCache | ProviderClient | HostClient
	> = Layer.effect(RomSync)(make());
}

const filesUnder = (fsx: ScanFs, dir: string): string[] => {
	const out: string[] = [];
	const visit = (d: string, depth: number) => {
		let entries: DirEnt[] = [];
		try {
			entries = fsx.readDir(d);
		} catch {
			return;
		}
		for (const e of entries) {
			const p = nodePath.join(d, e.name);
			if (e.isDir && depth < 4) visit(p, depth + 1);
			else if (e.isFile && !e.name.startsWith(".")) out.push(p);
		}
	};
	visit(dir, 0);
	return out.sort();
};

/** `update/` and `dlc/` beside a folder game's files, off the disk or a root's listing. */
export const addonsBeside = (
	gameDir: string,
	fsx: ScanFs = realScanFs,
): LocalAddons => {
	const out: LocalAddons = {};
	for (const kind of ["update", "dlc"] as const) {
		const files = filesUnder(fsx, nodePath.join(gameDir, kind));
		if (files.length > 0) out[kind] = files;
	}
	return out;
};

function make(): Effect.Effect<
	RomSyncService,
	never,
	RomConfig | RomCache | ProviderClient | HostClient | Scope.Scope
> {
	return Effect.gen(function* () {
		const cfg = yield* RomConfig;
		const cache = yield* RomCache;
		const provider = yield* ProviderClient;
		const host = yield* HostClient;
		const emulators = makeHostEmulators(host);
		const os = currentOs();

		const flush = (lines: ReadonlyArray<string>) =>
			Effect.forEach(lines, (l) => Effect.log(l), { discard: true });

		const loadOrDefault = cfg.load.pipe(
			Effect.orElseSucceed(() => resolveConfig({})),
		);

		// The catalog does not change while the host runs: asked once, then kept.
		let raw: RegistryPayload | undefined;
		const rawRegistry = Effect.suspend(() =>
			raw
				? Effect.succeed(raw)
				: emulators.registry.pipe(
						Effect.tap((r) =>
							Effect.sync(() => {
								raw = r;
							}),
						),
					),
		);
		const registryWith = (
			detected: ReadonlyArray<DetectedEmulator>,
			config: Config,
		) =>
			rawRegistry.pipe(
				Effect.map((r) =>
					makeRegistry(
						r,
						detected.map((d) => d.id),
						config.platforms ?? [],
					),
				),
			);
		const registry = Effect.gen(function* () {
			const config = yield* loadOrDefault;
			return yield* registryWith(yield* emulators.detected, config);
		});

		const known = (c: Cache) =>
			Object.values(c.romm ?? {}).flatMap((s) =>
				s.roms.map((r) => ({
					slug: r.platform_slug,
					folder: r.platform_fs_slug,
				})),
			);

		// A RomM download folder the runner cannot write into. Inside the sandbox an unbound
		// folder is simply missing, which is the same ask.
		const unwritable = (dirs: ReadonlyArray<string>): string[] =>
			[...new Set(dirs)].filter((dir) => {
				try {
					fs.accessSync(dir, fs.constants.W_OK);
					return false;
				} catch {
					return true;
				}
			});

		// The host drops an entry whose path no grant or declared read covers, whatever this process
		// can read: Windows has no sandbox, so `requestFolders` never asks for a readable folder.
		// A covered folder answers `granted` with no new row.
		let askedLaunch: string | undefined;
		const requestLaunchFolders = (dirs: ReadonlyArray<string>) => {
			const key = dirs.join("\0");
			if (key === askedLaunch || dirs.length === 0) return Effect.void;
			return requestAccess(dirs, "ROM Manager: games in the library").pipe(
				Effect.provideService(HostClient, host),
				Effect.tap(() =>
					Effect.sync(() => {
						askedLaunch = key;
					}),
				),
				Effect.asVoid,
			);
		};

		// Ask only when the unusable set changes; the host owns granting it. Each answer brings the
		// way to its folder: the host's own for a network folder.
		let askedFor: string | undefined;
		const access = new Map<
			string,
			{ readonly outcome: AccessRequestOutcome; readonly fs: FolderFs }
		>();
		const folderOf = (p: string) => holderOf(access, p)?.fs ?? localFolder();
		const requestFolders = (config: Config) => {
			const writes = unwritable(
				config.sources
					.filter((s) => s.enabled)
					.map((s) => s.downloadFolder?.trim() ?? "")
					.filter((d) => d !== ""),
			).sort();
			const dirs = unreachable([
				...systemRoots(config).map((r) => r.dir),
				...libraryFolders(config),
			])
				.filter((d) => !writes.includes(d))
				.sort();
			const key = [...dirs, ...writes.map((w) => `${w}+w`)].join("\0");
			if (key === askedFor) return Effect.void;
			if (dirs.length === 0 && writes.length === 0) {
				askedFor = key;
				access.clear();
				return Effect.void;
			}
			const asked = [...dirs, ...writes];
			return requestAccess(
				[...dirs, ...writes.map((path) => ({ path, write: true }))],
				"ROM Manager",
			).pipe(
				Effect.flatMap((rows) =>
					Effect.gen(function* () {
						// No restart follows a network grant or a sign-in: ask again on the next sync.
						const again = rows.some(
							(r) =>
								overLimit(r.outcome) ||
								r.outcome === "unreachable" ||
								(r.network === true && r.outcome === "pending"),
						);
						if (!again) askedFor = key;
						access.clear();
						// A row per folder, in the order asked; its own path is the host's spelling.
						for (const [i, r] of rows.entries()) {
							const dir = rows.length === asked.length ? asked[i] : r.path;
							if (dir) access.set(dir, { outcome: r, fs: yield* folderFor(r) });
						}
					}),
				),
				Effect.provideService(HostClient, host),
			);
		};

		// The emulators the library lacks, and the save grant while a server keeps saves, asked
		// from the host once per set. Outcomes come back in the order asked; `saves` is last.
		let askedEmulators: string | undefined;
		const requestOutcomes = new Map<string, string>();
		const requestEmulators = (
			wanted: ReadonlyArray<string>,
			cores: ReadonlyArray<string>,
			saves: boolean,
		) => {
			const ids = [
				...wanted,
				...cores.map((c) => `core:${c}`),
				...(saves ? ["saves"] : []),
			];
			const key = ids.join("\0");
			if (key === askedEmulators) return Effect.void;
			for (const id of [...requestOutcomes.keys()]) {
				if (!ids.includes(id)) requestOutcomes.delete(id);
			}
			if (ids.length === 0) {
				askedEmulators = key;
				return Effect.void;
			}
			return host
				.request("POST", "/plugin-access/requests", {
					paths: [],
					emulators: [...wanted],
					cores: [...cores],
					...(saves ? { saves: true } : {}),
					reason: "ROM Manager: games in the library need it",
				})
				.pipe(
					Effect.tap((value) =>
						Effect.sync(() => {
							const rows = Array.isArray(value) ? value : [];
							let full = false;
							ids.forEach((id, i) => {
								const row = rows[i] as { outcome?: unknown } | undefined;
								if (typeof row?.outcome === "string") {
									requestOutcomes.set(id, row.outcome);
									full ||= overLimit(row.outcome);
								}
							});
							if (!full) askedEmulators = key;
						}),
					),
					Effect.catch((e) =>
						Effect.logWarning(`emulator install request failed — ${e.message}`),
					),
					Effect.asVoid,
				);
		};

		// What the last compute linked: the apply that follows maps the host's ids through it.
		let links: Record<string, { remote: string; dir: string }> = {};
		let last: Computed | undefined;
		let unread: Record<string, Unread> = {};
		// The kit only logs a failed sync that no person asked for: kept here for the page.
		let failure: string | undefined;
		const noteFailure = (games?: number) => (cause: Cause.Cause<unknown>) =>
			Effect.sync(() => {
				if (!Cause.hasInterruptsOnly(cause))
					failure = syncFailure(Cause.squash(cause), games);
			});
		const texts = new Map<string, { stamp: string; text: string }>();

		const compute = Effect.gen(function* () {
			const config = withCommonLibraries(yield* cfg.load);
			yield* requestFolders(config);
			const detected = yield* emulators.detected;
			const reg = yield* registryWith(detected, config);
			const c = yield* cache.get;
			const scan = yield* listFolders(config, reg, {
				folderOf,
				outcomeOf: (dir) => holderOf(access, dir)?.outcome.outcome,
				platformOf: platformOfFolder(reg, known(c)),
				last: c.listings ?? {},
				texts,
			});
			unread = scan.unread;
			const remote = yield* scanRomm(
				config,
				cache,
				reg,
				undefined,
				scan.candidates,
				folderOf,
			);
			yield* flush([...scan.lines, ...remote.lines, ...remote.warnings]);
			const result = computeDesired({
				config,
				scan: [...listedOnly(remote.local, scan.roots), ...remote.candidates],
				detected: [...detected],
				registry: reg,
				skipped: remote.skipped,
				warnings: remote.warnings,
			});
			yield* requestEmulators(
				result.missing,
				result.missingCores,
				config.sources.some((s) => s.enabled && s.saves && s.token.trim()),
			);
			// One row per library folder, not one per platform folder in it.
			const lib = libraryFolders(config);
			yield* requestLaunchFolders(
				[
					...new Set(
						result.folders.map((d) => lib.find((l) => inside(d, l)) ?? d),
					),
				].sort(),
			);
			links = result.links;
			// Add-ons beside each local folder game, for its launch to install. A root listed from
			// its last scan keeps the add-ons found then.
			const localAddons: Record<string, LocalAddons> = {};
			for (const cand of remote.local) {
				if (!cand.isFolder) continue;
				const id = result.entries.find(
					(e) => e.detect?.install_dir === cand.gameDir,
				)?.external_id;
				if (!id) continue;
				const fsx = scan.scanFs.get(cand.rootDir);
				const found = fsx
					? addonsBeside(cand.gameDir, fsx)
					: c.localAddons?.[id];
				if (found && Object.keys(found).length > 0) localAddons[id] = found;
			}
			yield* cache
				.update((x) => ({
					...x,
					links: result.links,
					localAddons,
					listings: scan.listings,
				}))
				.pipe(Effect.ignore);
			last = {
				entries: result.entries,
				report: result.report,
				titles: result.titles,
			};
			// An apply that fails says so again; one the fingerprint skips has nothing to say.
			failure = undefined;
			return { entries: result.entries, report: result.report };
		}).pipe(Effect.tapCause(noteFailure()));

		const engine = yield* makeSyncEngine<
			SyncReport,
			ReadonlyArray<ProviderEntry>,
			HostClient
		>({
			compute: () => compute,
			// The echo is the only place the host's id meets ours; a launch needs it later.
			apply: (entries) =>
				provider.reconcile(PROVIDER_ID, entries).pipe(
					Effect.tap((rows) =>
						cache
							.update((c) => ({
								...c,
								hostIds: hostIdsOf(rows, links),
								localIds: localIdsOf(rows, links),
							}))
							.pipe(Effect.ignore),
					),
					Effect.tapCause(noteFailure(entries.length)),
					Effect.asVoid,
				),
			fingerprint: (entries) =>
				createHash("sha256")
					.update(`ids4:${JSON.stringify(entries)}${JSON.stringify(links)}`)
					.digest("hex"),
			lastSync: {
				get: cache.get.pipe(Effect.map((c) => c.lastSync)),
				set: (l: LastSync) =>
					cache.update((c) => ({ ...c, lastSync: l })).pipe(Effect.ignore),
			},
			settings: loadOrDefault.pipe(
				Effect.map((config) => ({
					pollInterval: Duration.minutes(Math.max(1, config.sync.pollMinutes)),
					watch: config.sync.watch,
					debounce: Duration.millis(config.sync.debounceMs),
					watchDirs: [
						...systemRoots(config).map((r) => r.dir),
						...libraryFolders(config),
					],
				})),
			),
		});

		const emulatorOf = (externalId: string, platform: string) =>
			Effect.gen(function* () {
				const config = yield* loadOrDefault;
				const reg = yield* registry;
				const p = reg.platforms.get(platform);
				if (!p) return undefined;
				return effectiveLaunch(p, config, config.gameOverrides[externalId])
					.emulator;
			}).pipe(Effect.orElseSucceed(() => undefined));

		const status: Effect.Effect<EngineStatus> = Effect.gen(function* () {
			const config = yield* loadOrDefault;
			const engineStatus = yield* engine.status;
			return {
				rootsConfigured: config.roots.length + config.sources.length,
				os,
				syncing: engineStatus.syncing,
				lastSync: engineStatus.lastSync ?? null,
				lastReport: engineStatus.lastReport ?? null,
				detectedAt: null,
				paths: {
					dir: nodePath.dirname(cfg.path),
					config: cfg.path,
					cache: cache.path,
				},
			} satisfies EngineStatus;
		});

		return {
			engine,
			preview: Effect.suspend(() =>
				last
					? Effect.succeed(last)
					: compute.pipe(Effect.map(() => last as Computed)),
			),
			failure: Effect.sync(() => failure),
			access: Effect.sync(() =>
				Object.fromEntries(
					[...access].map(([dir, a]) => [dir, a.outcome.outcome]),
				),
			),
			folderOf,
			unread: Effect.sync(() => unread),
			registry,
			detected: emulators.detected,
			requests: Effect.sync(() => Object.fromEntries(requestOutcomes)),
			forgetAnswers: () => {
				askedFor = undefined;
				askedLaunch = undefined;
				askedEmulators = undefined;
			},
			emulatorOf,
			status,
			statusChanges: Stream.concat(
				Stream.fromEffect(status),
				engine.changes.pipe(Stream.mapEffect(() => status)),
			),
		} satisfies RomSyncService;
	});
}
