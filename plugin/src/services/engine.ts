// PlayniteSync — the plugin's engine service: wires the pure domain (locate → read →
// compute) into the kit's generic SyncEngine (poll/watch/debounce/coalesce/fingerprint)
// and the ProviderClient reconcile. Also owns the EngineStatus assembly the API and the
// SSE feed share, the side-effect-light preview the Library page uses, and the allow-listed
// cover-art reader behind `/api/art`.

import * as fs from "node:fs";
import * as path from "node:path";
import {
	type Config,
	type EngineStatus,
	EXPORT_FILE,
	ExportUnavailable,
	type LibraryExport,
	type Location,
	type PlayniteInfo,
	type PreviewResult,
	type RunningTitle,
	resolveConfig,
	type SyncReport,
} from "@playnite/contract";
import {
	HostClient,
	type LastSync,
	makeSyncEngine,
	ProviderClient,
	pluginIngestDir,
	type SyncEngine,
} from "@punktfunk/plugin-kit";
import type { ProviderEntry } from "@punktfunk/plugin-kit/wire";
import {
	Context,
	Duration,
	Effect,
	Layer,
	Ref,
	type Scope,
	Stream,
} from "effect";
import { PLUGIN_NAME, PROVIDER_ID } from "../const.js";
import { artPaths, buildArtwork, mimeFor, previewArt } from "../domain/art.js";
import { locateExport, readExport } from "../domain/locate.js";
import { computeEntries } from "../domain/reconcile.js";
import { readRunning, sameTitles } from "../domain/running.js";
import { PlayniteCache } from "./cache.js";
import { PlayniteConfig } from "./config.js";

/**
 * How often the running export is re-read.
 *
 * This is the delay between the player quitting a game and the streaming session ending, so it
 * wants to be short; it costs one `readFileSync` of a document that is a few hundred bytes, and
 * nothing at all leaves the box unless the set actually changed.
 */
const RUNNING_POLL_MS = 3000;

/**
 * How often an unchanged report is restated to the host.
 *
 * The host stops believing a report it has not heard restated, which is what keeps a dead plugin
 * from pinning a session open forever — so this must sit well inside that window (90s at the time
 * of writing). It doubles as the retry cadence: a failed PUT is simply not restated until now.
 */
const RUNNING_RESTATE_MS = 30_000;

/** One cover the `/api/art` proxy is willing to serve. */
export interface ArtFile {
	readonly bytes: Uint8Array;
	readonly contentType: string;
}

export interface PlayniteSyncService {
	readonly engine: SyncEngine<SyncReport>;
	/** Read + compute the desired state. Art by PATH only (never inlined), NO reconcile. */
	readonly preview: Effect.Effect<PreviewResult, ExportUnavailable>;
	readonly status: Effect.Effect<EngineStatus>;
	/** The SSE feed: a full EngineStatus on every engine transition. */
	readonly statusChanges: Stream.Stream<EngineStatus>;
	/** Where the export was found — the CLI's `where`, without a full read. */
	readonly locate: Effect.Effect<Location>;
	/**
	 * Read one local cover, but ONLY if the currently-ingested export references it.
	 * `undefined` for anything else — the browser cannot ask this for an arbitrary file.
	 */
	readonly art: (file: string) => Effect.Effect<ArtFile | undefined>;
}

export class PlayniteSync extends Context.Service<
	PlayniteSync,
	PlayniteSyncService
>()("playnite/PlayniteSync") {
	// Layer.effect runs `make` in the LAYER's scope (Scope is excluded from R) — the
	// engine's watch/poll loops live exactly as long as the plugin runtime.
	static readonly layer: Layer.Layer<
		PlayniteSync,
		never,
		PlayniteConfig | PlayniteCache | ProviderClient | HostClient
	> = Layer.effect(PlayniteSync)(make());
}

const NO_LOCATION: Location = {
	dir: null,
	candidates: [],
	file: null,
	mtime: null,
	viaIngest: false,
	deniedDir: null,
};

/** The art allow-list, pinned to the export document it was derived from. */
interface AllowList {
	readonly file: string;
	readonly mtime: number;
	readonly paths: ReadonlySet<string>;
}

function make(): Effect.Effect<
	PlayniteSyncService,
	never,
	PlayniteConfig | PlayniteCache | ProviderClient | HostClient | Scope.Scope
> {
	return Effect.gen(function* () {
		const cfg = yield* PlayniteConfig;
		const cache = yield* PlayniteCache;
		const provider = yield* ProviderClient;
		// The raw mgmt-API seam, for the running report below.
		const host = yield* HostClient;
		const platform = process.platform;
		const ingest = pluginIngestDir(PLUGIN_NAME);

		// Observed state the status view reports (the old Engine's private fields).
		const lastLocation = yield* Ref.make<Location>(NO_LOCATION);
		const lastError = yield* Ref.make<string | undefined>(undefined);
		const lastPlaynite = yield* Ref.make<PlayniteInfo | undefined>(undefined);
		const allowList = yield* Ref.make<AllowList | undefined>(undefined);

		const loadOrDefault = cfg.load.pipe(
			Effect.orElseSucceed(() => resolveConfig({})),
		);

		/** Locate + read + decode, refreshing everything the status view and the art proxy
		 *  derive from the export. The one place an export failure is recorded. */
		const readCurrent = (
			config: Config,
		): Effect.Effect<LibraryExport, ExportUnavailable> =>
			Effect.gen(function* () {
				const location = locateExport(config);
				yield* Ref.set(lastLocation, location);
				if (location.file === null) {
					const message = `no exporter output under ${location.dir ?? "any Playnite data dir"} — is the Punktfunk Sync extension installed in Playnite?`;
					yield* Ref.set(lastError, message);
					return yield* Effect.fail(new ExportUnavailable({ message }));
				}
				const file = location.file;
				const exp = yield* Effect.try({
					try: () => readExport(file),
					catch: (cause) =>
						new ExportUnavailable({
							message: cause instanceof Error ? cause.message : String(cause),
						}),
				}).pipe(Effect.tapError((e) => Ref.set(lastError, e.message)));
				yield* Ref.set(lastError, undefined);
				yield* Ref.set(lastPlaynite, exp.playnite);
				yield* Ref.set(allowList, {
					file,
					mtime: location.mtime ?? 0,
					paths: artPaths(exp),
				});
				return exp;
			});

		const computeWith = (
			embedArt: boolean,
		): Effect.Effect<
			{ readonly entries: ProviderEntry[]; readonly report: SyncReport },
			ExportUnavailable
		> =>
			Effect.gen(function* () {
				const config = yield* loadOrDefault;
				const exp = yield* readCurrent(config);
				return computeEntries({
					exp,
					config,
					// The preview keeps its art, but always BY PATH (`previewArt`): the console's
					// Library page renders `entry.art.portrait` through the `/api/art` proxy, so a
					// preview that dropped art rendered every game as a placeholder and left that
					// whole proxy unreachable. Only the `dataurl` embed is heavy, and that is the
					// one thing `previewArt` takes back out.
					artFor: (g) =>
						buildArtwork(g, embedArt ? config.art : previewArt(config.art)),
				});
			});

		const engine = yield* makeSyncEngine<
			SyncReport,
			ReadonlyArray<ProviderEntry>,
			never
		>({
			compute: () => computeWith(true),
			apply: (entries) => provider.reconcile(PROVIDER_ID, entries),
			lastSync: {
				get: cache.get.pipe(Effect.map((c) => c.lastSync)),
				set: (last: LastSync) =>
					cache.update((c) => ({ ...c, lastSync: last })).pipe(Effect.ignore),
			},
			settings: loadOrDefault.pipe(
				Effect.map((config) => ({
					pollInterval: Duration.minutes(Math.max(1, config.sync.pollMinutes)),
					watch: config.sync.watch,
					debounce: Duration.millis(config.sync.debounceMs),
					watchDirs: watchTargets(config),
				})),
			),
		});

		/**
		 * What to watch: the ingest inbox ALWAYS (the de-privileged runner's only source,
		 * so an exporter drop reconciles within seconds even when the Playnite dir resolved
		 * elsewhere), plus the located Playnite dir's `ExtensionsData` when there is one.
		 * The kit's watcher set is best-effort — an absent dir is silently skipped and the
		 * interval poll covers it.
		 */
		function watchTargets(config: Config): string[] {
			const targets = new Set<string>([ingest]);
			const located = locateExport(config);
			if (located.dir !== null && !located.viaIngest) {
				const extData = path.join(located.dir, "ExtensionsData");
				targets.add(fs.existsSync(extData) ? extData : located.dir);
			}
			return [...targets];
		}

		const status: Effect.Effect<EngineStatus> = Effect.gen(function* () {
			const config = yield* loadOrDefault;
			const engineStatus = yield* engine.status;
			const location = yield* Ref.get(lastLocation);
			const exportError = yield* Ref.get(lastError);
			const playnite = yield* Ref.get(lastPlaynite);
			return {
				platform,
				// Before the first sync the status view would otherwise show nothing at all.
				location: location.file === null ? locateExport(config) : location,
				// Explicit nulls, never undefined — see the trap note in contract/domain.ts.
				exportError: exportError ?? null,
				playnite: playnite ?? null,
				artMode: config.art.mode,
				syncing: engineStatus.syncing,
				lastSync: engineStatus.lastSync ?? null,
				lastReport: engineStatus.lastReport ?? null,
				paths: {
					dir: path.dirname(cfg.path),
					config: cfg.path,
					cache: cache.path,
					ingest: path.join(ingest, EXPORT_FILE),
				},
			} satisfies EngineStatus;
		});

		// ------------------------------------------------------------- running state
		//
		// Playnite knows when a game starts and stops; the host does not, and for a title with no
		// install directory or executable to recognize — every emulated and manually added game —
		// it cannot work it out at all. So it is told. Deliberately its OWN loop rather than a
		// second job for the sync engine beside it: that one exists to reconcile a catalogue and
		// is paced for it (minutes, debounced, fingerprinted), where this is a fact with edges
		// that matter within seconds and a payload of a handful of ids.

		/** The last set we ATTEMPTED to send (not the last that succeeded — see the loop). */
		const lastAttempt = yield* Ref.make<ReadonlyArray<RunningTitle> | null>(
			null,
		);
		/** Epoch ms after which an unchanged set is restated (or a failed one retried). */
		const nextRestate = yield* Ref.make(0);
		/** The last reason we went quiet, so it is logged on the way in and not every tick. */
		const quietReason = yield* Ref.make<string | null>(null);

		const reportRunningOnce: Effect.Effect<void> = Effect.gen(function* () {
			const config = yield* loadOrDefault;
			if (!config.sync.reportRunning) return;

			// The running export lands beside the library one, in whichever drop point won — so
			// reuse what the last read resolved instead of searching again every three seconds.
			const located = yield* Ref.get(lastLocation);
			const file = located.file ?? locateExport(config).file;
			const read = readRunning(
				file === null ? ingest : path.dirname(file),
				Date.now(),
			);

			if (!read.usable) {
				// Say NOTHING rather than "nothing is running". The host's claim then expires on
				// its own and it goes back to recognizing games by their processes; an empty
				// report would instead assert that every game had stopped, and end a live session.
				const prev = yield* Ref.get(quietReason);
				if (prev !== read.reason) {
					yield* Ref.set(quietReason, read.reason);
					if ((yield* Ref.get(lastAttempt)) !== null) {
						yield* Effect.logInfo(
							`playnite: no longer reporting running games — ${read.reason}`,
						);
					}
				}
				yield* Ref.set(lastAttempt, null);
				return;
			}
			yield* Ref.set(quietReason, null);

			const previous = yield* Ref.get(lastAttempt);
			const due = Date.now() >= (yield* Ref.get(nextRestate));
			const changed = previous === null || !sameTitles(previous, read.titles);
			if (!changed && !due) return;

			// Stamped whatever happens, and BEFORE the outcome is known: a host that refuses this
			// (an older one has no such route) must be asked again on the restate cadence, not
			// three times a second. Tracking the attempt rather than the success is what bounds
			// that — the next restate resends whatever the last one failed to deliver.
			yield* Ref.set(lastAttempt, read.titles);
			yield* Ref.set(nextRestate, Date.now() + RUNNING_RESTATE_MS);
			if (changed) {
				yield* Effect.logDebug(
					`playnite: reporting ${read.titles.length} running game(s)`,
				);
			}
			// The kit's untyped host seam rather than its typed `ProviderClient.reportRunning`,
			// which is the same call: that one landed in plugin-kit 0.4.4 and going through it
			// would make this plugin unbuildable until the kit publishes, for no gain.
			yield* host
				.request("PUT", `/library/provider/${PROVIDER_ID}/running`, {
					running: read.titles,
				})
				.pipe(
					Effect.tapError((e) =>
						Effect.logDebug(
							`playnite: the host did not accept the running report (${e}) — it may predate the route; games will be tracked by process scanning`,
						),
					),
					Effect.ignore,
				);
		});

		yield* Effect.forkScoped(
			Effect.forever(
				Effect.sleep(Duration.millis(RUNNING_POLL_MS)).pipe(
					// One tick's failure must never end the loop; every branch above already
					// handles its own, so this is the belt to that pair of braces.
					Effect.andThen(reportRunningOnce.pipe(Effect.ignore)),
				),
			),
		);

		const art = (file: string): Effect.Effect<ArtFile | undefined> =>
			Effect.gen(function* () {
				const cached = yield* Ref.get(allowList);
				const config = yield* loadOrDefault;
				const located = locateExport(config);
				// Refresh when we have never read an export, or the file moved under us —
				// otherwise a cover added since the last sync would 404 until the next one.
				const stale =
					cached === undefined ||
					located.file !== cached.file ||
					(located.mtime ?? 0) !== cached.mtime;
				if (stale) yield* readCurrent(config).pipe(Effect.ignore);
				const allow = yield* Ref.get(allowList);
				if (allow === undefined || !allow.paths.has(file)) return undefined;
				const contentType = mimeFor(file);
				if (contentType === null) return undefined;
				return yield* Effect.try(
					(): ArtFile => ({ bytes: fs.readFileSync(file), contentType }),
				).pipe(Effect.orElseSucceed(() => undefined));
			});

		return {
			engine,
			preview: computeWith(false),
			status,
			// A fresh subscriber gets the CURRENT status immediately, then one frame per
			// engine transition — so the console's live view is right the moment it
			// connects, rather than blank until the next sync. Each frame is a full
			// snapshot, so the sliver between the two stages costs nothing.
			statusChanges: Stream.concat(
				Stream.fromEffect(status),
				engine.changes.pipe(Stream.mapEffect(() => status)),
			),
			locate: loadOrDefault.pipe(Effect.map(locateExport)),
			art,
		} satisfies PlayniteSyncService;
	});
}
