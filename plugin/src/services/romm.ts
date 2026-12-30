// The RomM side of a sync and a launch. `scanRomm` lists every configured server as candidates,
// falling back to the last list a server gave when it is unreachable. Downloads run through the
// host's install interface; by the time a launch is held its files are here, and the hold stages
// the platform's firmware, installs the title's add-ons and brings its saves down.
import * as fs from "node:fs";
import * as path from "node:path";
import { type FolderFs, localFolder } from "@punktfunk/plugin-kit";
import type { Config, RommCollection, Skipped } from "@rom-manager/contract";
import { Effect, Result } from "effect";
import type { Registry } from "../domain/registry.js";
import {
	externalIdFor,
	platformOfRom,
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
import {
	ADDON_KINDS,
	type Layout,
	layoutOf,
	missing,
	noSizes,
	platformDir,
	sizesIn,
	writePlaylist,
} from "../domain/romm/layout.js";
import { type Links, linksOf, versionsOf } from "../domain/romm/link.js";
import type { RomCandidate } from "../domain/scanner.js";
import type { Activity } from "./activity.js";
import type { Cache } from "./cache.js";
import { hostReadable } from "./folders.js";
import type { HostEmulators } from "./host.js";
import { type Profile, pullSaves } from "./saves.js";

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
	/** A chosen collection its server no longer has, one sentence per server. */
	warnings: string[];
	/** Log lines for the caller to flush. */
	lines: string[];
}

export type Source = Config["sources"][number];

/** A source with everything a scan needs, or why it is not scanned. */
export const ready = (
	source: Source,
): { base: string; key: string; root: string; token: string } | string => {
	if (!source.enabled) return "";
	const base = baseUrl(source.url);
	if (!base || !source.token.trim()) {
		return `${source.url || "A RomM server"} isn't signed in yet. Sign in under Sources.`;
	}
	if (!source.downloadFolder?.trim()) {
		return `${base}: choose where its games download before they are listed.`;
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

/** The collections a source's list is taken from, as one word; `""` is the whole library. */
const choiceOf = (source: Source): string =>
	source.collections
		.map((c) => `${c.kind}:${c.id}`)
		.sort()
		.join(" ");

/**
 * How a source is listed: the whole library, or what its chosen collections hold, each ROM once.
 * `gone` are the chosen ones the server doesn't have; without any of them left the list is empty,
 * never the whole library.
 */
const listingOf = async (client: RommClient, source: Source) => {
	const grouped = !source.allVersions;
	const chosen = source.collections;
	const there = chosen.length > 0 ? await client.collections() : [];
	const has = (c: RommCollection) =>
		there.some((x) => x.kind === c.kind && x.id === c.id);
	const list = async (platforms: ReadonlyArray<number>, ratings = false) => {
		const opts = { grouped, providerMetadata: ratings };
		if (chosen.length === 0) return client.roms(platforms, opts);
		const out = new Map<number, Rom>();
		for (const collection of chosen.filter(has)) {
			const had = new Set(out.keys());
			for (const rom of await client.roms(platforms, { ...opts, collection })) {
				// Two collections can hold two versions of one game.
				if (grouped && rom.sibling_roms?.some((s) => had.has(s.id))) continue;
				out.set(rom.id, rom);
			}
		}
		return [...out.values()];
	};
	return { list, gone: chosen.filter((c) => !has(c)) };
};

const goneText = (
	base: string,
	source: Source,
	gone: ReadonlyArray<RommCollection>,
): string =>
	gone.length === source.collections.length
		? `${base} lists no games — it no longer has any of the collections you chose. Choose others under Sources.`
		: `${base} no longer has the collection${gone.length > 1 ? "s" : ""} ${gone.map((c) => (c.name ? `"${c.name}"` : c.id)).join(", ")} you chose. The others are listed; choose again under Sources.`;

/** Platforms whose ratings didn't load in this process: asked again after a restart. */
const ratingsFailed = new Set<string>();

/**
 * `roms` with their age ratings. RomM names the board of a rating only in its providers' data, so
 * a platform holding a rated title that is new or changed is listed once more with it. The cache
 * answers for every other title; `[]` there is a title no known board rated.
 */
const withAgeRatings = (
	list: (platform: number) => Promise<ReadonlyArray<Rom>>,
	server: string,
	roms: ReadonlyArray<Rom>,
	before: ReadonlyMap<number, Rom>,
): Effect.Effect<ReadonlyArray<Rom>> =>
	Effect.gen(function* () {
		const known = roms.map((rom) => {
			const had = before.get(rom.id);
			return rom.age_ratings || had?.updated_at !== rom.updated_at
				? rom
				: { ...rom, age_ratings: had?.age_ratings };
		});
		const keyOf = (platform: number) => `${server}/${platform}`;
		const open = new Set(
			known
				.filter((x) => !x.age_ratings && x.metadatum?.age_ratings?.length)
				.map((x) => x.platform_id)
				.filter((id) => !ratingsFailed.has(keyOf(id))),
		);
		const ages = new Map<number, ReadonlyArray<string>>();
		for (const platform of open) {
			const full = yield* Effect.tryPromise(() => list(platform)).pipe(
				Effect.orElseSucceed(() => undefined),
			);
			if (!full) ratingsFailed.add(keyOf(platform));
			for (const rom of full ?? []) ages.set(rom.id, rom.age_ratings ?? []);
		}
		return known.map((rom) => {
			const found = ages.get(rom.id);
			return found ? { ...rom, age_ratings: found } : rom;
		});
	});

/**
 * `roms`, one entry per game, with each version downloaded here listed too: it stays playable, and
 * the main version is offered only while no other is on this host. `own` are the titles in the
 * host's own folders, which need no such entry. While the download folder can't be read, a version
 * listed last time stays.
 */
const withDownloaded = (
	roms: ReadonlyArray<Rom>,
	before: ReadonlyMap<number, Rom>,
	own: Links,
	at: { client: RommClient; root: string; folder: FolderFs },
): Effect.Effect<ReadonlyArray<Rom>> =>
	Effect.gen(function* () {
		const skip = new Set([
			...roms.map((x) => x.id),
			...[...own.of.values()].map((x) => x.romId),
		]);
		const versions = new Map(
			roms.map((rom) => [rom.id, versionsOf(rom, skip)]),
		);
		const dirs = new Set(
			roms
				.filter((rom) => versions.get(rom.id)?.length)
				.map((rom) => platformDir(rom, at.root)),
		);
		if (dirs.size === 0) return roms;
		// A title downloads into a folder named by its RomM id.
		const there = yield* Effect.forEach(dirs, (dir) =>
			at.folder.tree(dir).pipe(
				Effect.map((t) => t.entries.map((e) => path.join(dir, e.path))),
				Effect.catch((e) =>
					e._tag === "FolderUnreachable" ? Effect.fail(e) : Effect.succeed([]),
				),
			),
		).pipe(
			Effect.map((lists) => new Set(lists.flat())),
			Effect.orElseSucceed(() => undefined),
		);
		const isHere = (rom: Rom, id = rom.id) =>
			there
				? there.has(path.join(platformDir(rom, at.root), String(id)))
				: before.has(id);
		const out = yield* Effect.forEach(
			roms,
			(rom) =>
				Effect.gen(function* () {
					const others: Rom[] = [];
					for (const v of versions.get(rom.id) ?? []) {
						if (!isHere(rom, v.id)) continue;
						const kept =
							before.get(v.id) ??
							(yield* Effect.tryPromise(() => at.client.romDetail(v.id)).pipe(
								Effect.orElseSucceed(() => undefined),
							));
						if (kept) others.push(kept);
					}
					return others.length === 0 || own.here.has(rom.id) || isHere(rom)
						? [rom, ...others]
						: others;
				}),
			{ concurrency: DETAILS_AT_ONCE },
		);
		// Two games can name the same version; it is one entry.
		return [...new Map(out.flat().map((x) => [x.id, x])).values()];
	});

export const scanRomm = (
	config: Config,
	cache: CacheLike,
	registry: Registry,
	fetchImpl?: Fetch,
	local: ReadonlyArray<RomCandidate> = [],
	folderOf: (dir: string) => FolderFs = () => localFolder(),
): Effect.Effect<RommScan> =>
	Effect.gen(function* () {
		const out: RommScan = {
			candidates: [],
			local: [...local],
			skipped: [],
			warnings: [],
			lines: [],
		};
		for (const source of config.sources) {
			const r = ready(source);
			if (typeof r === "string") {
				if (r) out.lines.push(r);
				continue;
			}
			const client = makeClient(r.base, r.token, fetchImpl);
			const grouped = !source.allVersions;
			const choice = choiceOf(source);
			const fetched = yield* Effect.tryPromise({
				try: async () => {
					const version = await client.heartbeat().catch(() => "");
					const list = await client.platforms();
					const ids = list
						.filter(
							(p) =>
								registry.find(p.slug) !== undefined ||
								registry.find(p.fs_slug) !== undefined,
						)
						.map((p) => p.id);
					const { list: listed, gone } = await listingOf(client, source);
					return { version, roms: await listed(ids), listed, gone };
				},
				catch: (e) => e,
			}).pipe(Effect.result);
			let roms: ReadonlyArray<Rom>;
			const noFiles = new Set<number>();
			if (Result.isSuccess(fetched)) {
				const { gone, listed } = fetched.success;
				if (gone.length > 0) out.warnings.push(goneText(r.base, source, gone));
				// A title on disk here needs no file list; one that is a single file neither. The rest
				// ask for theirs once, and keep it until RomM says the title changed.
				const own = linksOf(fetched.success.roms, out.local, registry, grouped);
				const before = new Map(
					((yield* cache.get).romm?.[r.key]?.roms ?? []).map((x) => [x.id, x]),
				);
				const rated = yield* withAgeRatings(
					(platform) => listed([platform], true),
					r.key,
					fetched.success.roms,
					before,
				);
				roms = yield* Effect.forEach(
					grouped
						? yield* withDownloaded(rated, before, own, {
								client,
								root: r.root,
								folder: folderOf(r.root),
							})
						: rated,
					(rom) => {
						if (own.here.has(rom.id) || rom.has_simple_single_file === true) {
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
				yield* cache
					.update((c) => ({
						...c,
						romm: {
							...c.romm,
							[r.key]: {
								at: Date.now(),
								base: r.base,
								roms: [...roms],
								...(choice ? { choice } : {}),
								...(fetched.success.version
									? { version: fetched.success.version }
									: {}),
							},
						},
					}))
					.pipe(Effect.ignore);
			} else {
				const last = (yield* cache.get).romm?.[r.key];
				// A list from before this choice can hold what is not chosen: nothing until RomM answers.
				const usable = choice === "" || last?.choice === choice;
				roms = usable ? (last?.roms ?? []) : [];
				const error = String(fetched.failure);
				yield* cache
					.update((c) => ({
						...c,
						romm: {
							...c.romm,
							[r.key]: {
								...last,
								at: last?.at ?? 0,
								base: r.base,
								roms: last?.roms ?? [],
								error,
								failedAt: Date.now(),
							},
						},
					}))
					.pipe(Effect.ignore);
				out.lines.push(
					`romm ${r.base}: ${error} — ${
						last && usable
							? `listing the ${roms.length} titles it gave last time`
							: "nothing listed yet"
					}`,
				);
			}
			const { of, here } = linksOf(roms, out.local, registry, grouped);
			out.local = out.local.map((c) => {
				const link = of.get(c);
				return link
					? {
							...c,
							linked: {
								externalId: externalIdFor(r.key, link.romId),
								...(link.extra ? { extra: true } : {}),
							},
						}
					: c;
			});
			for (const rom of roms) {
				if (noFiles.has(rom.id) && !here.has(rom.id)) {
					out.skipped.push({
						external_id: externalIdFor(r.key, rom.id),
						title: title(rom),
						reason: "RomM didn't list its files this time",
					});
				}
			}
			const listed = roms.filter((x) => !here.has(x.id) && !noFiles.has(x.id));
			// One listing per platform folder says which titles are downloaded.
			const sizes = yield* sizesIn(folderOf(r.root), [
				...new Set(listed.map((rom) => platformDir(rom, r.root))),
			]).pipe(
				Effect.catch((e) =>
					Effect.sync(() => {
						out.lines.push(`romm ${r.base}: ${e.message}`);
						return noSizes;
					}),
				),
			);
			const built = rommCandidates({
				roms: listed,
				base: r.base,
				serverKey: r.key,
				root: r.root,
				registry,
				sizes,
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

/** The host's ids for our local titles no server lists. */
export const localIdsOf = (
	rows: ReadonlyArray<{ id: string; external_id?: string }>,
	links: Readonly<Record<string, unknown>> = {},
): Record<string, string> =>
	Object.fromEntries(
		rows.flatMap((r) =>
			r.external_id && !romIdOf(r.external_id) && !links[r.external_id]
				? [[`custom:${r.id}`, r.external_id]]
				: [],
		),
	);

/** A title's download under way. An install click, a pause and a cancel reach the same one. */
export interface Job {
	done: Promise<void>;
	readonly abort: AbortController;
	/** Why it was stopped: a pause keeps the partial files, a cancel discards them. */
	stop?: "pause" | "cancel";
	/** Bytes on disk and the title's total (0 when unknown), as the last chunk left them. */
	bytes: { done: number; total: number };
	phase?: string;
}

/** One download per title at a time. */
export const inFlight = new Map<string, Job>();

/** What a download tells its caller as it goes. */
export interface DownloadHooks {
	readonly progress?: (job: Job) => void;
	/** Once it ends: `error` absent when every file arrived. The job is done when this is. */
	readonly end?: (job: Job, error?: unknown) => void | Promise<void>;
}

/** Sum of a layout's known file sizes. */
export const sizeOf = (layout: Layout): number =>
	layout.files.reduce((n, f) => n + Math.max(0, f.size), 0);

/**
 * Fetch whatever of `layout` is missing into `folder`, then write its playlist. `onProgress`
 * hears the title's bytes on disk (files already there count in full) and which file it is on,
 * when there are several.
 */
export const fetchFiles = async (
	client: Pick<RommClient, "download">,
	romId: number,
	layout: Layout,
	opts: {
		signal?: AbortSignal;
		onProgress?: (done: number, total: number, phase?: string) => void;
		folder?: FolderFs;
	} = {},
): Promise<void> => {
	const folder = opts.folder ?? localFolder();
	const total = sizeOf(layout);
	const todo = missing(
		layout,
		await Effect.runPromise(sizesIn(folder, [layout.dir])),
	);
	let base = total - todo.reduce((n, f) => n + Math.max(0, f.size), 0);
	const count = layout.files.length;
	for (const [i, f] of todo.entries()) {
		const name = encodeURIComponent(f.rel.split("/").pop() ?? f.rel);
		const phase =
			count > 1 ? `File ${count - todo.length + i + 1} of ${count}` : undefined;
		opts.signal?.throwIfAborted();
		await client.download(
			f.id !== undefined
				? `/api/roms/${f.id}/files/content/${name}`
				: `/api/roms/${romId}/content/${name}`,
			path.join(layout.dir, f.rel),
			{
				...(opts.signal ? { signal: opts.signal } : {}),
				onBytes: (n) => opts.onProgress?.(base + n, total, phase),
				folder,
			},
		);
		base += Math.max(0, f.size);
	}
	await Effect.runPromise(writePlaylist(layout, folder));
};

/** `rom`'s download into `folder`, started unless one already runs for `id`. */
export const startDownload = (
	id: string,
	client: Pick<RommClient, "download">,
	rom: Rom,
	layout: Layout,
	hooks: DownloadHooks = {},
	folder?: FolderFs,
): Job => {
	const running = inFlight.get(id);
	if (running) return running;
	const job: Job = {
		done: Promise.resolve(),
		abort: new AbortController(),
		bytes: { done: 0, total: sizeOf(layout) },
	};
	job.done = fetchFiles(client, rom.id, layout, {
		signal: job.abort.signal,
		onProgress: (done, total, phase) => {
			job.bytes = { done, total };
			job.phase = phase;
			hooks.progress?.(job);
		},
		...(folder ? { folder } : {}),
	})
		.then(
			() => hooks.end?.(job),
			async (e) => {
				await hooks.end?.(job, e);
				throw e;
			},
		)
		.finally(() => inFlight.delete(id));
	// Nobody may await it; an unhandled rejection would end the plugin.
	job.done.catch((e) => {
		if (!job.stop)
			console.warn(`romm: ${title(rom)} did not download — ${String(e)}`);
	});
	inFlight.set(id, job);
	return job;
};

export interface HoldDeps {
	readonly config: Effect.Effect<Config, unknown>;
	readonly cache: CacheLike;
	readonly registry: Effect.Effect<Registry, unknown>;
	readonly fetchImpl?: Fetch;
	/** Test seam: the client for a server. */
	readonly client?: (base: string, token: string) => RommClient;
	readonly host: HostEmulators;
	readonly activity: Activity;
	/** This plugin's state folder as it sees it; firmware is staged in `firmware/<platform>`. */
	readonly stateDir: string;
	/** The RomM device this host is for a server and a person; registered on first use. */
	readonly deviceId: (
		source: Source,
		client: RommClient,
		profile?: Profile,
	) => Effect.Effect<string, unknown>;
	/** The emulator a title launches with, as the reconcile decides it. */
	readonly emulatorOf: (
		externalId: string,
		platform: string,
	) => Effect.Effect<string | undefined>;
	/** The way to a configured folder; the plugin's own disk by default. */
	readonly folderOf?: (path: string) => FolderFs;
}

/** A folder game's launch file is the one its platform's marker names (`code/*.rpx`). */
export const markersFor = (registry: Registry, rom: Rom) =>
	platformOfRom(registry, rom)?.folder?.markers;

/** A client for a server and a token. */
export const clientFor = (
	deps: Pick<HoldDeps, "client" | "fetchImpl">,
	base: string,
	token: string,
) => (deps.client ?? ((b, t) => makeClient(b, t, deps.fetchImpl)))(base, token);

/**
 * The RomM account a person's saves sync as: the source's own for the owner, theirs from
 * `accounts` for a person on another seat. `undefined` when they aren't signed in there.
 */
export const accountOf = (
	source: Source,
	profile?: Profile,
): { token: string; deviceId?: string } | undefined => {
	const a = profile
		? source.accounts?.[profile.id]
		: {
				token: source.token,
				...(source.deviceId ? { deviceId: source.deviceId } : {}),
			};
	return a?.token.trim() ? a : undefined;
};

/** People told their saves stay on their seat, by `<server>|<profile id>`: once each. */
const toldNoAccount = new Set<string>();

/** Test seam. */
export const _toldForTests = toldNoAccount;

/**
 * What one of our RomM titles needs: its server's settings, its cached record and a client.
 * `undefined` for an id that isn't a RomM one; fails when its server is off or gone.
 */
export const resolveRomm = (
	externalId: string,
	deps: Pick<HoldDeps, "config" | "cache" | "client" | "fetchImpl">,
) =>
	Effect.gen(function* () {
		const ref = romIdOf(externalId);
		if (!ref) return undefined;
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
		if (typeof r === "string" || !source) {
			return yield* Effect.fail(
				new Error(
					(typeof r === "string" && r) || "this RomM source is switched off",
				),
			);
		}
		const cached = (yield* deps.cache.get).romm?.[r.key]?.roms.find(
			(rom) => rom.id === ref.romId,
		);
		const client = clientFor(deps, r.base, r.token);
		return { ref, config, source, r, cached, client };
	});

/** Firmware RomM keeps for the platform, staged for the host, files it lost left out. */
const stageFirmware = (client: RommClient, platformId: number, dir: string) =>
	Effect.tryPromise(async () => {
		const files = (await client.firmware(platformId)).filter(
			(f) =>
				!f.missing_from_fs &&
				f.file_name !== "" &&
				!/[\\/]/.test(f.file_name) &&
				!f.file_name.startsWith("."),
		);
		if (files.length === 0) return 0;
		fs.mkdirSync(dir, { recursive: true });
		for (const f of files) {
			const dest = path.join(dir, f.file_name);
			try {
				if (fs.statSync(dest).size === f.file_size_bytes) continue;
			} catch {}
			await client.download(
				`/api/firmware/${f.id}/content/${encodeURIComponent(f.file_name)}`,
				dest,
			);
		}
		return files.length;
	});

/**
 * A title's add-ons handed to its emulator once each: `files` are absolute paths by kind. What
 * the emulator can't take is said once, in the activity.
 */
export const installAddons = (
	p: {
		externalId: string;
		title: string;
		emulator: string;
		platform: string;
		files: Readonly<
			Partial<Record<(typeof ADDON_KINDS)[number], ReadonlyArray<string>>>
		>;
	},
	deps: Pick<HoldDeps, "host" | "cache" | "activity" | "registry">,
) =>
	Effect.gen(function* () {
		const registry = yield* deps.registry;
		const can = registry.emulators.get(p.emulator)?.content?.[p.platform] ?? [];
		const done = (yield* deps.cache.get).addons ?? {};
		for (const kind of ADDON_KINDS) {
			const all = p.files[kind] ?? [];
			const key = (f: string) => {
				let size = 0;
				try {
					size = fs.statSync(f).size;
				} catch {}
				return `${p.emulator}/${f}@${size}`;
			};
			const todo = all.filter((f) => done[key(f)] === undefined);
			if (todo.length === 0) continue;
			if (!can.includes(kind)) {
				yield* deps.cache
					.update((c) => ({
						...c,
						addons: {
							...c.addons,
							...Object.fromEntries(todo.map((f) => [key(f), 0])),
						},
					}))
					.pipe(Effect.ignore);
				deps.activity.add({
					level: "warn",
					game: p.externalId,
					text: `${p.title} — its ${kind === "dlc" ? "DLC" : "update"} downloaded; this emulator installs it itself`,
				});
				continue;
			}
			// The host goes on installing past the hold's limit, and what it installed is recorded.
			const steps = yield* deps.host
				.installContent(p.emulator, {
					platform: p.platform,
					kind,
					files: todo,
				})
				.pipe(
					Effect.tap(() =>
						deps.cache
							.update((c) => ({
								...c,
								addons: {
									...c.addons,
									...Object.fromEntries(todo.map((f) => [key(f), Date.now()])),
								},
							}))
							.pipe(Effect.ignore),
					),
					Effect.uninterruptible,
				);
			const failed = steps.filter((s) => s.outcome === "failed");
			deps.activity.add({
				level: failed.length > 0 ? "warn" : "info",
				game: p.externalId,
				text:
					failed.length > 0
						? `${p.title} — ${failed.length} add-on${failed.length > 1 ? "s" : ""} didn't install: ${failed[0]?.note ?? ""}`
						: `${p.title} — ${kind === "dlc" ? "DLC" : "update"} installed`,
			});
		}
	}).pipe(
		Effect.catch((e) =>
			Effect.logWarning(`add-ons: ${p.title} — ${String(e)}`),
		),
	);

/**
 * The `game.launching` hold for a RomM title (or a local copy of one). Not ours: returns at once.
 * Firmware, add-ons and saves are made ready; a launch never fails on any of them. With
 * `profile` the saves are that person's on their seat, synced as their own RomM account.
 */
export const rommHold = (
	app: string | null | undefined,
	deps: HoldDeps,
	profile?: Profile,
): Effect.Effect<void, Error> =>
	Effect.gen(function* () {
		const c0 = yield* deps.cache.get;
		const externalId = externalIdOfApp(app, c0.hostIds);
		if (!externalId) return;
		const t = yield* resolveRomm(externalId, deps);
		if (!t) return;
		const { ref, source, r, cached, client } = t;
		const registry = yield* deps.registry.pipe(
			Effect.mapError((e) => new Error(String(e))),
		);
		const rom =
			cached ??
			(yield* Effect.tryPromise({
				try: () => client.romDetail(ref.romId),
				catch: (e) =>
					new Error(`RomM didn't answer for this title — ${String(e)}`),
			}));
		const platform = platformOfRom(registry, rom);
		if (!platform) return;
		const copy = Object.values(c0.links ?? {}).find(
			(l) => l.remote === externalId,
		);
		const layout = copy
			? undefined
			: layoutOf(rom, r.root, platform.folder?.markers);
		const folderOf = deps.folderOf ?? (() => localFolder());
		const sizes = layout
			? yield* sizesIn(folderOf(r.root), [layout.dir]).pipe(
					Effect.orElseSucceed(() => noSizes),
				)
			: noSizes;
		if (layout && missing(layout, sizes).length > 0) {
			deps.activity.add({
				level: "warn",
				game: externalId,
				text: `${title(rom)} — started before its files finished downloading`,
			});
		}
		const emulator = yield* deps.emulatorOf(externalId, platform.id);
		if (!emulator) return;
		const staged = yield* stageFirmware(
			client,
			rom.platform_id,
			path.join(deps.stateDir, "firmware", platform.id),
		).pipe(Effect.orElseSucceed(() => 0));
		if (staged > 0)
			yield* Effect.logDebug(
				`firmware: ${staged} file(s) staged for ${platform.id}`,
			);
		if (layout?.addons) {
			yield* installAddons(
				{
					externalId,
					title: title(rom),
					emulator,
					platform: platform.id,
					files: yield* hostReadable(
						Object.fromEntries(
							Object.entries(layout.addons).map(([k, rels]) => [
								k,
								(rels ?? []).map((rel) => path.join(layout.dir, rel)),
							]),
						),
						folderOf,
						deps.stateDir,
					),
				},
				deps,
			);
		}
		if (!source.saves) return;
		if (!registry.emulators.get(emulator)?.saves?.includes(platform.id)) return;
		const account = accountOf(source, profile);
		if (!account) {
			// Only a person can lack one: `ready` refused a source without the owner's token.
			const told = `${r.key}|${profile?.id}`;
			if (profile && !toldNoAccount.has(told)) {
				toldNoAccount.add(told);
				deps.activity.add({
					level: "info",
					game: externalId,
					text: `${title(rom)} — saves stay on this seat; sign ${profile.name} in to RomM to sync them`,
				});
			}
			return;
		}
		const saves = profile ? clientFor(deps, r.base, account.token) : client;
		const deviceId = yield* deps
			.deviceId(source, saves, profile)
			.pipe(Effect.orElseSucceed(() => undefined));
		if (!deviceId) return;
		yield* pullSaves(
			{
				externalId,
				title: title(rom),
				romId: rom.id,
				server: r.key,
				emulator,
				platform: platform.id,
				...(copy ? { game: copy.dir } : layout ? { game: layout.dir } : {}),
				...(profile ? { profile } : {}),
			},
			{
				host: deps.host,
				client: saves,
				deviceId,
				cache: deps.cache,
				stateDir: deps.stateDir,
				activity: deps.activity,
			},
		);
	});
