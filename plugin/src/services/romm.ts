// The RomM side of a sync and a launch. `scanRomm` lists every configured server as candidates,
// falling back to the last list a server gave when it is unreachable. `rommHold` runs while the
// host holds a launch: it fetches whatever of the title's files are missing, from the cached ROM
// when the server is away, and lets an oversized download finish in the background.
import * as fs from "node:fs";
import type { Config, Skipped } from "@rom-manager/contract";
import { Effect, Result } from "effect";
import { resolvePlatforms } from "../domain/platforms.js";
import {
	externalIdFor,
	romIdOf,
	rommCandidates,
	title,
} from "../domain/romm/candidates.js";
import {
	baseUrl,
	type Fetch,
	makeClient,
	type Rom,
	type RommClient,
	serverKey,
} from "../domain/romm/client.js";
import { stageFirmware } from "../domain/romm/firmware.js";
import {
	isComplete,
	type Layout,
	layoutOf,
	missing,
	writePlaylist,
} from "../domain/romm/layout.js";
import { localCopies } from "../domain/romm/link.js";
import { platformIdForSlug } from "../domain/romm/platforms.js";
import type { RomCandidate } from "../domain/scanner.js";
import type { Cache } from "./cache.js";
import { type PrepareHost, prepareEmulator } from "./prepare.js";
import { emulatorFor, pullAndArm, type SaveSyncDeps } from "./saves.js";

/** The slice of the cache store the RomM side touches. */
export interface CacheLike {
	readonly get: Effect.Effect<Cache>;
	readonly update: (f: (c: Cache) => Cache) => Effect.Effect<unknown, unknown>;
}

export interface RommScan {
	candidates: RomCandidate[];
	/** The local titles handed in, each one a server lists too marked as its copy. */
	local: RomCandidate[];
	skipped: Skipped[];
	/** Log lines for the caller to flush. */
	lines: string[];
}

/** A source with everything a scan needs, or why it is not scanned. */
const ready = (
	source: Config["sources"][number],
): { base: string; key: string; root: string; token: string } | string => {
	if (!source.enabled) return "";
	const base = baseUrl(source.url);
	if (!base || !source.token.trim()) {
		return `romm ${source.url || "(no address)"}: needs a server address and a client API token`;
	}
	if (!source.downloadFolder?.trim()) {
		return `romm ${base}: choose a download folder before its titles are listed`;
	}
	return {
		base,
		key: serverKey(base),
		root: source.downloadFolder.trim(),
		token: source.token.trim(),
	};
};

/** How many titles' file lists are asked for at once. */
const DETAILS_AT_ONCE = 4;

export const scanRomm = (
	config: Config,
	cache: CacheLike,
	fetchImpl?: Fetch,
	local: ReadonlyArray<RomCandidate> = [],
): Effect.Effect<RommScan> =>
	Effect.gen(function* () {
		const out: RommScan = {
			candidates: [],
			local: [...local],
			skipped: [],
			lines: [],
		};
		if (config.sources.length === 0) return out;
		const platforms = resolvePlatforms(config.platforms);
		for (const source of config.sources) {
			const r = ready(source);
			if (typeof r === "string") {
				if (r) out.lines.push(r);
				continue;
			}
			const client = makeClient(r.base, r.token, fetchImpl);
			const fetched = yield* Effect.tryPromise({
				try: async () => {
					const list = await client.platforms();
					const ids = list
						.filter((p) => platformIdForSlug(p.slug, p.fs_slug) !== undefined)
						.map((p) => p.id);
					return client.roms(ids);
				},
				catch: (e) => e,
			}).pipe(Effect.result);
			let roms: ReadonlyArray<Rom>;
			const noFiles = new Set<number>();
			if (Result.isSuccess(fetched)) {
				// A title on disk here needs no file list; one that is a single file neither. The rest
				// ask for theirs once, and keep it until RomM says the title changed.
				const onDisk = localCopies(fetched.success, out.local);
				const before = new Map(
					((yield* cache.get).romm?.[r.key]?.roms ?? []).map((x) => [x.id, x]),
				);
				const filled = yield* Effect.forEach(
					fetched.success,
					(rom) => {
						if (onDisk.has(rom.id) || rom.has_simple_single_file === true) {
							return Effect.succeed(rom);
						}
						const kept = before.get(rom.id);
						if (kept?.files?.length && kept.updated_at === rom.updated_at) {
							return Effect.succeed({ ...rom, files: kept.files });
						}
						return Effect.tryPromise(() => client.romDetail(rom.id)).pipe(
							Effect.orElseSucceed(() => {
								noFiles.add(rom.id);
								return rom;
							}),
						);
					},
					{ concurrency: DETAILS_AT_ONCE },
				);
				roms = filled;
				yield* cache
					.update((c) => ({
						...c,
						romm: {
							...c.romm,
							[r.key]: { at: Date.now(), base: r.base, roms: [...roms] },
						},
					}))
					.pipe(Effect.ignore);
			} else {
				const last = (yield* cache.get).romm?.[r.key];
				roms = last?.roms ?? [];
				out.lines.push(
					`romm ${r.base}: ${String(fetched.failure)} — ${
						last
							? `listing the ${roms.length} titles it gave last time`
							: "nothing listed yet"
					}`,
				);
			}
			const copies = localCopies(roms, out.local);
			out.local = out.local.map((c) => {
				const rom = roms.find((x) => copies.get(x.id) === c);
				return rom
					? { ...c, linked: { externalId: externalIdFor(r.key, rom.id) } }
					: c;
			});
			for (const rom of roms) {
				if (noFiles.has(rom.id) && !copies.has(rom.id)) {
					out.skipped.push({
						external_id: externalIdFor(r.key, rom.id),
						title: title(rom),
						reason: "RomM didn't list its files this time",
					});
				}
			}
			const built = rommCandidates({
				roms: roms.filter((x) => !copies.has(x.id) && !noFiles.has(x.id)),
				base: r.base,
				serverKey: r.key,
				root: r.root,
				platforms,
			});
			out.candidates.push(...built.candidates);
			out.skipped.push(...built.skipped);
		}
		return out;
	});

/**
 * Our external id behind the host's game id, if the title is a RomM one: the id the last
 * reconcile mapped (`custom:<id>`), or the id itself under a store claim
 * (`rom-manager:romm/<server>/<id>`).
 */
export const externalIdOfApp = (
	app: string | null | undefined,
	hostIds?: Readonly<Record<string, string>>,
): string | undefined => {
	if (!app) return undefined;
	const bare =
		hostIds?.[app] ??
		(app.startsWith("rom-manager:") ? app.slice("rom-manager:".length) : app);
	return romIdOf(bare) ? bare : undefined;
};

/**
 * The host's ids (`custom:<id>`) for the RomM titles among what a reconcile echoed: the ones a
 * server lists, and the local ones that are a copy of such a title.
 */
export const hostIdsOf = (
	rows: ReadonlyArray<{ id: string; external_id?: string }>,
	links: Readonly<Record<string, { remote: string }>> = {},
): Record<string, string> =>
	Object.fromEntries(
		rows.flatMap((r) => {
			if (!r.external_id) return [];
			const remote = romIdOf(r.external_id)
				? r.external_id
				: links[r.external_id]?.remote;
			return remote ? [[`custom:${r.id}`, remote]] : [];
		}),
	);

/** One download per title at a time; a launch while it runs waits for the same one. */
const inFlight = new Map<string, Promise<void>>();

/** Fetch whatever of `layout` is missing, then write its playlist. */
export const fetchFiles = async (
	client: Pick<RommClient, "download">,
	romId: number,
	layout: Layout,
): Promise<void> => {
	for (const f of missing(layout)) {
		const name = encodeURIComponent(f.rel.split("/").pop() ?? f.rel);
		await client.download(
			f.id !== undefined
				? `/api/roms/${f.id}/files/content/${name}`
				: `/api/roms/${romId}/content/${name}`,
			`${layout.dir}/${f.rel}`,
		);
	}
	writePlaylist(layout);
};

export interface HoldDeps {
	readonly config: Effect.Effect<Config, unknown>;
	readonly cache: CacheLike;
	readonly fetchImpl?: Fetch;
	/** Test seam: the client for a server. */
	readonly client?: (
		base: string,
		token: string,
	) => Pick<RommClient, "download" | "romDetail"> &
		Partial<Pick<RommClient, "firmware">>;
	/** Save sync around the session; absent in tests that only download. */
	readonly saves?: Pick<SaveSyncDeps, "detect" | "env" | "walk">;
	/** Ask the host to let this plugin write into a folder; true when it may already. */
	readonly requestWrite?: (path: string) => Effect.Effect<boolean>;
	/** Ask the host to make the emulator ready; absent in tests that only download. */
	readonly prepare?: PrepareHost;
	/**
	 * This plugin's state directory as it sees it. RomM's firmware is staged under
	 * `firmware/<platform>` there, and named to the host by that relative path: the sandbox
	 * mounts the directory somewhere the host does not.
	 */
	readonly stateDir?: string;
}

/**
 * The `game.launching` hold. Not ours, or already complete on disk: returns at once. Otherwise the
 * files download while the host waits; past the hold they keep going, so the next launch finds
 * the game ready.
 */
export const rommHold = (
	app: string | null | undefined,
	deps: HoldDeps,
): Effect.Effect<void, Error> =>
	Effect.gen(function* () {
		const externalId = externalIdOfApp(app, (yield* deps.cache.get).hostIds);
		const ref = externalId ? romIdOf(externalId) : undefined;
		if (!externalId || !ref) return;
		const config = yield* deps.config.pipe(
			Effect.mapError(
				(e) => new Error(`ROM Manager's settings didn't load — ${String(e)}`),
			),
		);
		const source = config.sources.find((s) => {
			const base = baseUrl(s.url);
			return base !== undefined && serverKey(base) === ref.serverKey;
		});
		const r = source
			? ready(source)
			: "this RomM server is no longer configured";
		if (typeof r === "string") {
			return yield* Effect.fail(
				new Error(r || "this RomM source is switched off"),
			);
		}
		const cached = (yield* deps.cache.get).romm?.[r.key]?.roms.find(
			(rom) => rom.id === ref.romId,
		);
		const client = (deps.client ?? makeClient)(r.base, r.token, deps.fetchImpl);
		// A folder game's launch file is the one its platform's marker names (`code/*.rpx`).
		const markersOf = (rom: Rom) =>
			resolvePlatforms(config.platforms).get(
				platformIdForSlug(rom.platform_slug, rom.platform_fs_slug) ?? "",
			)?.folder?.markers;
		// The emulator made ready, then saves, so both are there when the game starts; neither
		// blocks the launch. The server's firmware is staged first, for the host to put in place.
		const prepare = deps.prepare;
		const readyEmulator = (rom: Rom) =>
			prepare
				? Effect.gen(function* () {
						const emulator = emulatorFor(config, rom, externalId);
						if (!emulator) return;
						const rel = `firmware/${rom.platform_fs_slug || rom.platform_slug}`;
						const stateDir = deps.stateDir;
						const staged =
							stateDir && "firmware" in client
								? yield* Effect.tryPromise(() =>
										stageFirmware(
											client as RommClient,
											rom.platform_id,
											`${stateDir}/${rel}`,
										),
									).pipe(
										Effect.catch((e) =>
											Effect.logWarning(
												`firmware: RomM's firmware didn't download — ${String(e)}`,
											).pipe(Effect.as(false)),
										),
									)
								: false;
						yield* prepareEmulator(prepare, emulator, {
							platform: rom.platform_slug,
							...(staged ? { firmware_dir: rel } : {}),
						});
					})
				: Effect.void;
		const syncSaves = (rom: Rom, layoutDir: string) =>
			readyEmulator(rom).pipe(
				Effect.andThen(
					deps.saves && source?.saves && "saves" in client
						? pullAndArm(
								{ externalId, rom, layoutDir, client: client as RommClient },
								{
									config: deps.config,
									cache: deps.cache,
									...deps.saves,
									...(deps.requestWrite
										? { requestWrite: deps.requestWrite }
										: {}),
								},
							)
						: Effect.void,
				),
			);
		// A copy on this host's own disk: nothing to fetch, only its saves travel.
		const copy = Object.values((yield* deps.cache.get).links ?? {}).find(
			(l) => l.remote === externalId,
		);
		if (copy) {
			const rom =
				cached ??
				(yield* Effect.tryPromise({
					try: () => client.romDetail(ref.romId),
					catch: (e) =>
						new Error(`RomM didn't answer for this title — ${String(e)}`),
				}));
			yield* syncSaves(rom, copy.dir);
			return;
		}
		// Complete on disk: no server needed, so a title plays through an outage.
		if (cached) {
			const l = layoutOf(cached, r.root, markersOf(cached));
			if (l && isComplete(l)) {
				yield* syncSaves(cached, l.dir);
				return;
			}
		}
		const rom = cached?.files?.length
			? cached
			: yield* Effect.tryPromise({
					try: () => client.romDetail(ref.romId),
					catch: (e) =>
						new Error(`RomM didn't answer for this title — ${String(e)}`),
				});
		const layout = layoutOf(rom, r.root, markersOf(rom));
		if (!layout) {
			return yield* Effect.fail(
				new Error(`${title(rom)}: its file names aren't safe to write`),
			);
		}
		if (isComplete(layout)) {
			yield* syncSaves(rom, layout.dir);
			return;
		}
		try {
			fs.mkdirSync(layout.dir, { recursive: true });
		} catch (e) {
			return yield* Effect.fail(
				new Error(
					`Couldn't create ${layout.dir} — ${String(e)}. Allow ROM Manager to write to the download folder.`,
				),
			);
		}
		const id = externalIdFor(r.key, rom.id);
		let job = inFlight.get(id);
		if (!job) {
			yield* Effect.logInfo(`romm: downloading ${title(rom)}`);
			job = fetchFiles(client, rom.id, layout).finally(() =>
				inFlight.delete(id),
			);
			// Past the hold nobody awaits it; an unhandled rejection would end the plugin.
			job.catch((e) =>
				console.warn(`romm: ${title(rom)} did not download — ${String(e)}`),
			);
			inFlight.set(id, job);
		}
		yield* Effect.tryPromise({
			try: () => job,
			catch: (e) => new Error(`${title(rom)} didn't download — ${String(e)}`),
		});
		yield* syncSaves(rom, layout.dir);
	});
