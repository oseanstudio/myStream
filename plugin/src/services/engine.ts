// RomSync — the plugin's engine service: wires the pure domain (scan → compute) into the kit's
// generic SyncEngine (poll/watch/debounce/coalesce/fingerprint) and the ProviderClient reconcile.
// What an emulator is, plays and needs comes from the host's registry; which copies exist, from
// the host's detection. Covers and details come from the host's Art & Metadata sources.

import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as nodePath from "node:path";
import {
	HostClient,
	type LastSync,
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
	type RomRoot,
	resolveConfig,
	type SyncReport,
} from "@rom-manager/contract";
import { Context, Duration, Effect, Layer, type Scope, Stream } from "effect";
import { currentOs } from "../domain/quote.js";
import { computeDesired, effectiveLaunch } from "../domain/reconcile.js";
import { makeRegistry, type Registry } from "../domain/registry.js";
import {
	inside,
	libraryFolders,
	libraryRoots,
	listedOnly,
	platformOfFolder,
	systemRoots,
	withCommonLibraries,
} from "../domain/romm/library.js";
import { type RomCandidate, realScanFs, scanRoot } from "../domain/scanner.js";
import { type Cache, RomCache } from "./cache.js";
import { RomConfig } from "./config.js";
import { makeHostEmulators } from "./host.js";
import { hostIdsOf, localIdsOf, scanRomm } from "./romm.js";

export const PROVIDER_ID = "rom-manager";

/** The host turned a request down only because a list was full: ask again on the next sync. */
export const overLimit = (outcome: string) =>
	outcome.startsWith("refused:") && outcome.endsWith("_limit");

export interface Computed {
	readonly entries: ReadonlyArray<ProviderEntry>;
	readonly report: SyncReport;
	readonly titles: Readonly<
		Record<string, { platform: string; dir: string; source: string }>
	>;
}

/** A title's add-on files on disk, found beside a folder game (`update/`, `dlc/`). */
export type LocalAddons = Partial<Record<"update" | "dlc", string[]>>;

export interface RomSyncService {
	readonly engine: SyncEngine<SyncReport>;
	/** The last compute's entries, report and titles; a compute when there is none yet. */
	readonly preview: Effect.Effect<Computed, unknown>;
	/** The host's answer for each folder this plugin asked to reach, by folder. */
	readonly access: Effect.Effect<Record<string, string>>;
	/** The host's registry, with each platform's default on this host. */
	readonly registry: Effect.Effect<Registry, unknown>;
	/** The copies the host has, fresh. */
	readonly detected: Effect.Effect<ReadonlyArray<DetectedEmulator>>;
	/** The host's answer per emulator the library lacks and this plugin asked it to install. */
	readonly requests: Effect.Effect<Record<string, string>>;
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

const subfolders = (dir: string): string[] => {
	try {
		return fs
			.readdirSync(dir, { withFileTypes: true })
			.filter((e) => e.isDirectory() && !e.name.startsWith("."))
			.map((e) => e.name);
	} catch {
		return [];
	}
};

const filesUnder = (dir: string): string[] => {
	const out: string[] = [];
	const visit = (d: string, depth: number) => {
		let entries: fs.Dirent[] = [];
		try {
			entries = fs.readdirSync(d, { withFileTypes: true });
		} catch {
			return;
		}
		for (const e of entries) {
			const p = nodePath.join(d, e.name);
			if (e.isDirectory() && depth < 4) visit(p, depth + 1);
			else if (e.isFile() && !e.name.startsWith(".")) out.push(p);
		}
	};
	visit(dir, 0);
	return out.sort();
};

/** `update/` and `dlc/` beside a folder game's files. */
export const addonsBeside = (gameDir: string): LocalAddons => {
	const out: LocalAddons = {};
	for (const kind of ["update", "dlc"] as const) {
		const files = filesUnder(nodePath.join(gameDir, kind));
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

		const rootsOf = (config: Config, c: Cache, reg: Registry) => [
			...systemRoots(config),
			...libraryRoots(config, subfolders, platformOfFolder(reg, known(c))),
		];

		const scanAll = (
			roots: ReadonlyArray<RomRoot & { platform: string }>,
			reg: Registry,
			lines: string[],
		): RomCandidate[] => {
			const out: RomCandidate[] = [];
			for (const root of roots) {
				const platform =
					reg.platforms.get(root.platform) ?? reg.find(root.platform);
				if (!platform) {
					lines.push(
						`scan: ${root.dir} is for "${root.platform}", which no emulator here plays`,
					);
					continue;
				}
				try {
					out.push(
						...scanRoot(realScanFs, root.dir, platform, [
							...(root.excludes ?? []),
						]),
					);
				} catch (e) {
					lines.push(`scan: ${root.dir}: ${e}`);
				}
			}
			return out;
		};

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

		// Ask only when the unusable set changes; the host owns granting it.
		let askedFor: string | undefined;
		const accessOutcomes = new Map<string, string>();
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
				return Effect.void;
			}
			return requestAccess(
				[...dirs, ...writes.map((path) => ({ path, write: true }))],
				"ROM Manager",
			).pipe(
				Effect.provideService(HostClient, host),
				Effect.tap((rows) =>
					Effect.sync(() => {
						if (!rows.some((r) => overLimit(r.outcome))) askedFor = key;
						accessOutcomes.clear();
						for (const r of rows) accessOutcomes.set(r.path, r.outcome);
					}),
				),
				Effect.asVoid,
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

		const compute = Effect.gen(function* () {
			const config = withCommonLibraries(yield* cfg.load);
			yield* requestFolders(config);
			const detected = yield* emulators.detected;
			const reg = yield* registryWith(detected, config);
			const lines: string[] = [];
			const c = yield* cache.get;
			const roots = rootsOf(config, c, reg);
			const scan = scanAll(roots, reg, lines);
			const remote = yield* scanRomm(config, cache, reg, undefined, scan);
			yield* flush([...lines, ...remote.lines]);
			const result = computeDesired({
				config,
				scan: [...listedOnly(remote.local, roots), ...remote.candidates],
				detected: [...detected],
				registry: reg,
				skipped: remote.skipped,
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
			// Add-ons beside each local folder game, for its launch to install.
			const localAddons: Record<string, LocalAddons> = {};
			for (const cand of remote.local) {
				if (!cand.isFolder) continue;
				const found = addonsBeside(cand.gameDir);
				if (Object.keys(found).length > 0) {
					const id = result.entries.find(
						(e) => e.detect?.install_dir === cand.gameDir,
					)?.external_id;
					if (id) localAddons[id] = found;
				}
			}
			yield* cache
				.update((x) => ({ ...x, links: result.links, localAddons }))
				.pipe(Effect.ignore);
			last = {
				entries: result.entries,
				report: result.report,
				titles: result.titles,
			};
			return { entries: result.entries, report: result.report };
		});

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
			access: Effect.sync(() => Object.fromEntries(accessOutcomes)),
			registry,
			detected: emulators.detected,
			requests: Effect.sync(() => Object.fromEntries(requestOutcomes)),
			emulatorOf,
			status,
			statusChanges: Stream.concat(
				Stream.fromEffect(status),
				engine.changes.pipe(Stream.mapEffect(() => status)),
			),
		} satisfies RomSyncService;
	});
}
