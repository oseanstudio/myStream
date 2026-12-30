// The HttpApi implementation + live feeds, composed as the Layer `serveUi` mounts. Each handler
// assembles one screen from the last compute, the cache and the host; each action changes one
// thing through the config service and resyncs. Built from live service values, so the handlers
// share the plugin runtime's singletons.
import * as path from "node:path";
import {
	type CacheStore,
	type ConfigService,
	HostClient,
	type HostClientService,
	httpApiEnv,
	requestAccess,
	sseRoute,
} from "@punktfunk/plugin-kit";
import {
	ACTIVITY_PATH,
	ActionFailed,
	type ActivityLine,
	type Config,
	EVENTS_EVENT,
	EVENTS_PATH,
	type GameRow,
	type GameView,
	NotFound,
	type Problem,
	type RomConfigSchema,
	RomManagerApi,
	resolveConfig,
	type SourceView,
	SyncFailed,
	SyncInProgress,
	type SyncReport,
	type SystemView,
} from "@rom-manager/contract";
import { Effect, Layer, Queue, Stream } from "effect";
import type { HttpRouter } from "effect/http";
import { HttpApiBuilder } from "effect/http-api";
import { effectiveLaunch } from "../domain/reconcile.js";
import type { Registry } from "../domain/registry.js";
import { romIdOf } from "../domain/romm/candidates.js";
import {
	baseUrl,
	makeClient,
	RommError,
	serverKey,
} from "../domain/romm/client.js";
import { layoutOf, missing, noSizes, sizesIn } from "../domain/romm/layout.js";
import type { Activity } from "./activity.js";
import type { CacheSchema } from "./cache.js";
import { type Computed, overLimit, type RomSyncService } from "./engine.js";
import { type Unread, under } from "./folders.js";
import type { HostEmulators } from "./host.js";
import { inFlight } from "./romm.js";
import { type Profile, resolveConflict, type SaveDeps } from "./saves.js";
import {
	addFolder,
	addServer,
	edit,
	type Pending,
	parseId,
	patchAccount,
	type SignIns,
} from "./sources.js";

export interface ApiDeps {
	readonly sync: RomSyncService;
	readonly config: ConfigService<typeof RomConfigSchema>;
	readonly cache: CacheStore<typeof CacheSchema>;
	readonly host: HostClientService;
	readonly emulators: HostEmulators;
	readonly activity: Activity;
	readonly signIns: SignIns;
	/** What a conflict's resolution needs: the person's client on its server, and their device. */
	readonly saveDeps: (
		externalId: string,
		profile?: Profile,
	) => Effect.Effect<SaveDeps, Error>;
}

/**
 * The host's profiles besides the owner, from `GET /profiles`. `shared`: it plays on the owner's
 * desktop rather than a seat of its own. `undefined` from a host that doesn't say which is the
 * owner's.
 */
export const peopleOf = (
	value: unknown,
): Array<{ id: string; name: string; shared: boolean }> | undefined => {
	const rows = (Array.isArray(value) ? value : []) as Array<{
		id?: unknown;
		display_name?: unknown;
		owner?: unknown;
		shared?: unknown;
	}>;
	if (!rows.some((row) => typeof row.owner === "boolean")) return undefined;
	return rows.flatMap((row) => {
		if (typeof row.id !== "string" || row.owner === true) return [];
		const name =
			typeof row.display_name === "string" && row.display_name
				? row.display_name
				: row.id;
		return [{ id: row.id, name, shared: row.shared === true }];
	});
};

const fail = (message: string) => new ActionFailed({ message });
const nothing = (what: string) => new NotFound({ what });
const nul = <T>(v: T | undefined | null): T | null =>
	v === undefined ? null : v;

/** What the host's refusal of a folder means to the person, and the next move. */
const refusedText = (dir: string, rule: string): string => {
	switch (rule) {
		case "not_directory":
			return `ROM Manager can't use ${dir} — there is no folder there. Check the path under Sources.`;
		case "broad_root":
			return `ROM Manager can't use ${dir} — the host doesn't open a whole drive or share. Choose a folder inside it under Sources.`;
		case "protected_path":
			return `ROM Manager can't use ${dir} — the host keeps that folder from plugins. Choose another folder under Sources.`;
		case "write_not_owned":
			return `ROM Manager can't download into ${dir} — another account owns it. Choose a folder of your own under Sources.`;
		default:
			return `ROM Manager can't use ${dir} — the host turned it down. Choose another folder under Sources.`;
	}
};

const unreadText = (dir: string, why: Unread): string =>
	why === "signed_out"
		? `ROM Manager couldn't open ${dir} — nobody is signed in on the host. Its games stay listed as last seen until someone signs in.`
		: why === "offline"
			? `ROM Manager couldn't open ${dir} — the share didn't answer. Its games stay listed as last seen; check that the server is on.`
			: `ROM Manager couldn't read ${dir}. Its games stay listed as last seen; check that the folder is still there.`;

/**
 * A notice per folder the operator named that the host refused or the last scan couldn't read.
 * A folder ROM Manager tried on its own (a common library folder) raises none.
 */
export const folderNotices = (
	config: Config,
	access: Readonly<Record<string, string>>,
	unread: Readonly<Record<string, Unread>>,
): Problem[] => {
	const named = [
		...config.roots.map((r, n) => ({ dir: r.dir.trim(), id: `folder:${n}` })),
		...config.sources.flatMap((s, n) =>
			s.enabled
				? [s.libraryFolder, s.downloadFolder].flatMap((d) =>
						d?.trim() ? [{ dir: d.trim(), id: `server:${n}` }] : [],
					)
				: [],
		),
	];
	const sourceOf = (dir: string) => named.find((x) => under(dir, x.dir))?.id;
	const out: Problem[] = [];
	for (const [dir, outcome] of Object.entries(access)) {
		const id = sourceOf(dir);
		if (!id || !outcome.startsWith("refused:") || overLimit(outcome)) continue;
		out.push({
			id: `refused:${dir}`,
			kind: "access",
			text: refusedText(dir, outcome.slice("refused:".length)),
			action: "Change",
			target: `source:${id}`,
		});
	}
	for (const [dir, why] of Object.entries(unread)) {
		if (!sourceOf(dir)) continue;
		out.push({
			id: `unread:${dir}`,
			kind: "access",
			text: unreadText(dir, why),
			action: null,
			target: null,
		});
	}
	return out;
};

/** What keeps titles out of the library: a failed sync, the entry limit, the scan's warnings. */
export const libraryNotices = (
	report: SyncReport,
	failure: string | undefined,
	/** A server is listed, so its collections can narrow the list. */
	server = false,
): Problem[] => [
	...(failure
		? [{ id: "sync", kind: "sync", text: failure, action: null, target: null }]
		: []),
	...(report.truncated > 0
		? [
				{
					id: "limit",
					kind: "limit",
					text: `${report.truncated} game${report.truncated > 1 ? "s aren't" : " isn't"} listed — ROM Manager stops at ${report.included}. ${
						server
							? "Choose collections of a RomM server under Sources, or raise sync.maxEntries in the config file."
							: "Raise sync.maxEntries in the config file, then sync."
					}`,
					action: server ? "Sources" : "Settings",
					target: server ? "source:" : "settings",
				},
			]
		: []),
	...report.warnings.map((text) => ({
		id: `scan:${text}`,
		kind: "scan",
		text,
		action: null,
		target: null,
	})),
];

/** Which folder or server a title came from. */
const sourceOf = (config: Config, externalId: string, dir: string): string => {
	const ref = romIdOf(externalId);
	if (ref) {
		const n = config.sources.findIndex((s) => {
			const b = baseUrl(s.url);
			return b !== undefined && serverKey(b) === ref.serverKey;
		});
		return n >= 0 ? `server:${n}` : "";
	}
	const n = config.roots.findIndex((r) => under(dir, r.dir));
	if (n >= 0) return `folder:${n}`;
	const m = config.sources.findIndex(
		(s) => s.libraryFolder && under(dir, s.libraryFolder),
	);
	return m >= 0 ? `server:${m}` : "";
};

export const makeApi = (
	deps: ApiDeps,
): Layer.Layer<never, never, HttpRouter.HttpRouter> => {
	const config = deps.config.load.pipe(
		Effect.orElseSucceed(() => resolveConfig({})),
	);
	const computed = deps.sync.preview.pipe(
		Effect.orElseSucceed(
			(): Computed => ({
				entries: [],
				report: {
					considered: 0,
					included: 0,
					skipped: [],
					excluded: [],
					warnings: [],
					truncated: 0,
					perPlatform: {},
					overWarn: false,
				},
				titles: {},
			}),
		),
	);
	const registry = deps.sync.registry.pipe(
		Effect.mapError((e) =>
			fail(`The host's emulators didn't answer — ${String(e)}`),
		),
	);
	const resync = Effect.forkDetach(deps.sync.engine.reconfigure);
	const notices = Effect.gen(function* () {
		const { report } = yield* computed;
		return libraryNotices(
			report,
			yield* deps.sync.failure,
			(yield* config).sources.some((s) => s.enabled),
		);
	});

	// ── Games ──

	const rows = Effect.gen(function* () {
		const c = yield* config;
		const reg = yield* registry.pipe(Effect.orElseSucceed(() => undefined));
		const { entries, report, titles } = yield* computed;
		const conflicts = Object.values((yield* deps.cache.get).conflicts ?? {});
		const name = (p: string) => reg?.platforms.get(p)?.name ?? p;
		const row = (
			id: string,
			title: string,
			state: GameRow["state"],
			extra: Partial<GameRow> = {},
		): GameRow => {
			const t = titles[id];
			const platform =
				t?.platform ?? reg?.find(id.split("/")[0] ?? "")?.id ?? "";
			return {
				id,
				title,
				system: platform,
				systemName: name(platform),
				source: sourceOf(c, id, t?.dir ?? ""),
				state,
				reason: null,
				bytes: null,
				cover: null,
				conflicts: conflicts.filter((x) => x.externalId === id).length,
				...extra,
			};
		};
		const out: GameRow[] = entries.map((e) =>
			row(
				e.external_id,
				e.title,
				inFlight.has(e.external_id)
					? "downloading"
					: e.install?.state === "missing"
						? "missing"
						: "ready",
				{
					bytes: nul(e.install?.size_bytes),
					cover: nul(e.art?.portrait),
				},
			),
		);
		for (const s of report.skipped)
			out.push(row(s.external_id, s.title, "skipped", { reason: s.reason }));
		for (const x of report.excluded)
			out.push(row(x.external_id, x.title, "hidden"));
		return out.sort((a, b) => a.title.localeCompare(b.title));
	});

	const gameView = (id: string) =>
		Effect.gen(function* () {
			const all = yield* rows;
			const game = all.find((r) => r.id === id);
			if (!game) return yield* Effect.fail(nothing("game"));
			const c = yield* config;
			const reg = yield* registry;
			const platform = reg.platforms.get(game.system);
			const over = c.gameOverrides[id];
			const emulator = platform
				? effectiveLaunch(platform, c, over).emulator
				: "";
			const detected = yield* deps.sync.detected;
			const emulators = reg.ranked(game.system).map((e) => ({
				id: e,
				name: reg.emulators.get(e)?.name ?? e,
				here: detected.some((d) => d.id === e),
			}));
			const cache = yield* deps.cache.get;
			// A local copy plays from disk; its saves follow the RomM title it is linked to.
			const remote = cache.links?.[id]?.remote;
			const synced = remote ?? id;
			const ref = romIdOf(synced);
			const files: Array<GameView["files"][number]> = [];
			if (ref && !remote) {
				const rom = cache.romm?.[ref.serverKey]?.roms.find(
					(r) => r.id === ref.romId,
				);
				const source = c.sources.find((s) => {
					const b = baseUrl(s.url);
					return b !== undefined && serverKey(b) === ref.serverKey;
				});
				const layout =
					rom && source?.downloadFolder
						? layoutOf(rom, source.downloadFolder, platform?.folder?.markers)
						: undefined;
				if (layout && source?.downloadFolder) {
					const sizes = yield* sizesIn(
						deps.sync.folderOf(source.downloadFolder),
						[layout.dir],
					).pipe(Effect.orElseSucceed(() => noSizes));
					const gone = new Set(missing(layout, sizes).map((f) => f.rel));
					const kindOf = (rel: string) =>
						Object.entries(layout.addons ?? {}).find(([, rels]) =>
							rels?.includes(rel),
						)?.[0] ?? "game";
					for (const f of layout.files) {
						files.push({
							kind: kindOf(f.rel),
							name: f.rel,
							bytes: f.size,
							here: !gone.has(f.rel),
						});
					}
				}
			}
			const reg2 = reg.emulators.get(emulator);
			const syncs = reg2?.saves?.includes(game.system) ?? false;
			const anchors = ref ? (cache.saveAnchors?.[synced] ?? {}) : {};
			const units = syncs
				? yield* deps.emulators
						.units(
							emulator,
							game.system,
							cache.links?.[id]?.dir ?? (yield* titleDir(id)),
						)
						.pipe(Effect.orElseSucceed(() => []))
				: [];
			const conflicts = Object.values(cache.conflicts ?? {}).filter(
				(x) => x.externalId === synced,
			);
			return {
				game,
				emulator,
				emulators,
				chosen: nul(over?.emulator),
				extraArgs: nul(over?.extraArgs),
				files,
				saves: [
					...units.map((u) => ({
						name: u.name,
						kind: u.kind,
						shared: u.shared === true,
						bytes: u.size,
						changed: u.modified,
						synced: anchors[u.name]
							? Date.parse(anchors[u.name]?.at ?? "") || null
							: null,
						conflict: nul(
							conflicts.find((x) => !x.profile && x.slot === u.name)?.id,
						),
					})),
					// A seat's units aren't listed here, so its conflict stands as its own row.
					...conflicts.flatMap((x) =>
						x.profile
							? [
									{
										name: `${x.slot} (${x.profile.name})`,
										kind: x.kind === "card" ? "memcard" : "save",
										shared: x.kind === "card",
										bytes: 0,
										changed: Date.parse(x.localAt ?? "") || x.at,
										synced: null,
										conflict: x.id,
									},
								]
							: [],
					),
				],
				savesNote: !ref
					? "Saves stay on this host: it isn't on a RomM server."
					: syncs
						? null
						: `${reg2?.name ?? emulator} keeps saves hermir can't move yet.`,
				addonsNote: reg2?.content?.[game.system]?.length
					? null
					: files.some((f) => f.kind !== "game")
						? `${reg2?.name ?? emulator} installs updates and DLC itself.`
						: null,
			} satisfies GameView;
		});

	const titleDir = (id: string) =>
		computed.pipe(Effect.map((x) => x.titles[id]?.dir));

	const patchGame = (
		id: string,
		p: typeof import("@rom-manager/contract").GamePatch.Type,
	) =>
		edit(deps.config, (raw) => {
			const all = { ...(raw.gameOverrides ?? {}) };
			const cur = { ...(all[id] ?? {}) } as Record<string, unknown>;
			const set = (k: string, v: unknown) => {
				if (v === undefined) return;
				if (v === null || v === false || v === "") delete cur[k];
				else cur[k] = v;
			};
			set("exclude", p.hidden);
			set("emulator", p.emulator);
			set("extraArgs", p.extraArgs);
			set("title", p.title);
			if (Object.keys(cur).length === 0) delete all[id];
			else all[id] = cur as never;
			return { ...raw, gameOverrides: all };
		}).pipe(Effect.mapError((e) => fail(String(e))));

	// ── Systems ──

	const firmwareCache = new Map<
		string,
		{ at: number; value: Pick<SystemView, "firmware" | "firmwareNote"> }
	>();
	const firmwareOf = (emulator: string, platform: string, reg: Registry) =>
		Effect.gen(function* () {
			const key = `${emulator}/${platform}`;
			const hit = firmwareCache.get(key);
			if (hit && Date.now() - hit.at < 60_000) return hit.value;
			const need = reg.emulators.get(emulator)?.firmware?.[platform];
			let value: Pick<SystemView, "firmware" | "firmwareNote">;
			if (!need) value = { firmware: "none", firmwareNote: null };
			else {
				const s = yield* deps.emulators
					.firmware(emulator, platform)
					.pipe(Effect.orElseSucceed(() => undefined));
				value = !s
					? {
							firmware: need.optional ? "none" : "missing",
							firmwareNote: nul(need.note),
						}
					: s.found.some((f) => f.known === false) && !s.ok
						? {
								firmware: "wrong",
								firmwareNote:
									"The firmware file there isn't a known good dump.",
							}
						: {
								firmware: s.ok ? "ok" : need.optional ? "none" : "missing",
								firmwareNote: nul(need.note),
							};
			}
			firmwareCache.set(key, { at: Date.now(), value });
			return value;
		});

	const systems = Effect.gen(function* () {
		const c = yield* config;
		const reg = yield* registry;
		const detected = yield* deps.sync.detected;
		const requests = yield* deps.sync.requests;
		const counts = new Map<string, number>();
		for (const r of yield* rows) {
			if (r.state === "hidden") continue;
			counts.set(r.system, (counts.get(r.system) ?? 0) + 1);
		}
		const out: SystemView[] = [];
		for (const [id, games] of counts) {
			const p = reg.platforms.get(id);
			if (!p) continue;
			const launch = effectiveLaunch(p, c, undefined);
			const emu = reg.emulators.get(launch.emulator);
			out.push({
				id,
				name: p.name,
				games,
				emulator: launch.emulator,
				chosen: c.platformLaunch[id] !== undefined,
				emulators: reg.ranked(id).map((e) => {
					const r = reg.emulators.get(e);
					return {
						id: e,
						name: r?.name ?? e,
						copy: nul(detected.find((d) => d.id === e)?.kind),
						offered: r?.offered === true,
						request: nul(requests[e]),
						noInstall: nul(r?.no_install),
					};
				}),
				...(detected.some((d) => d.id === launch.emulator)
					? yield* firmwareOf(launch.emulator, id, reg)
					: { firmware: "none", firmwareNote: null }),
				saves: emu?.saves?.includes(id) === true,
				addons: [...(emu?.content?.[id] ?? [])],
				core: nul(launch.core),
				extraArgs: nul(launch.extraArgs),
			});
		}
		return out.sort(
			(a, b) => b.games - a.games || a.name.localeCompare(b.name),
		);
	});

	// ── Sources ──

	const listedPeople = deps.host.request("GET", "/profiles").pipe(
		Effect.map(peopleOf),
		Effect.orElseSucceed(() => undefined),
	);

	const sources = Effect.gen(function* () {
		const c = yield* config;
		const cache = yield* deps.cache.get;
		const all = yield* rows;
		// Everyone besides the owner, as the host lists them now; the people once seen when it
		// doesn't answer.
		const listed = yield* listedPeople;
		const people =
			listed ??
			Object.entries(cache.profiles ?? {}).map(([id, name]) => ({
				id,
				name,
				shared: false,
			}));
		const count = (id: string) => {
			const mine = all.filter((r) => r.source === id && r.state !== "skipped");
			return {
				games: mine.length,
				systems: new Set(mine.map((r) => r.system)).size,
				onHost: mine.filter((r) => r.state === "ready").length,
				onHostBytes: mine.reduce(
					(n, r) => n + (r.state === "ready" ? (r.bytes ?? 0) : 0),
					0,
				),
			};
		};
		const folders: SourceView[] = c.roots.map((r, n) => ({
			id: `folder:${n}`,
			kind: "folder",
			name: r.dir,
			enabled: true,
			...count(`folder:${n}`),
			platform: nul(r.platform),
			version: null,
			signedIn: true,
			user: null,
			downloadFolder: null,
			libraryFolder: null,
			saves: false,
			allVersions: false,
			collections: [],
			freeBytes: null,
			listedAt: nul(cache.lastSync?.at),
			error: null,
			signIn: null,
			accounts: [],
		}));
		const pendingView = (p: Pending | undefined) =>
			p ? { code: p.code, url: p.url, expiresAt: p.expiresAt } : null;
		// A share that doesn't answer holds the page no longer than this.
		const free = yield* Effect.forEach(
			c.sources,
			(s) =>
				s.downloadFolder
					? deps.sync
							.folderOf(s.downloadFolder)
							.free(s.downloadFolder)
							.pipe(
								Effect.timeout("3 seconds"),
								Effect.orElseSucceed(() => undefined),
							)
					: Effect.succeed(undefined),
			{ concurrency: 4 },
		);
		const servers: SourceView[] = c.sources.map((s, n) => {
			const b = baseUrl(s.url);
			const key = b ? serverKey(b) : "";
			const seen = cache.romm?.[key];
			const p = deps.signIns.pending(key);
			// A sign-in whose profile left the host stays listed, so it can be signed out.
			const ids = new Set([
				...people.map((x) => x.id),
				...Object.keys(s.accounts ?? {}),
			]);
			return {
				id: `server:${n}`,
				kind: "server",
				name: s.url,
				enabled: s.enabled,
				...count(`server:${n}`),
				platform: null,
				version: nul(seen?.version),
				signedIn: s.token.trim() !== "",
				user: nul(s.user),
				downloadFolder: nul(s.downloadFolder),
				libraryFolder: nul(s.libraryFolder),
				saves: s.saves,
				allVersions: s.allVersions,
				collections: s.collections,
				freeBytes: nul(free[n]),
				listedAt: seen?.at ? seen.at : null,
				error:
					seen?.error && (seen.failedAt ?? 0) >= (seen.at ?? 0)
						? seen.error
						: null,
				signIn: pendingView(p),
				accounts: [...ids].map((id) => {
					const a = s.accounts?.[id];
					const person = people.find((x) => x.id === id);
					return {
						profile: id,
						name: person?.name ?? cache.profiles?.[id] ?? id,
						signedIn: (a?.token.trim() ?? "") !== "",
						user: nul(a?.user),
						signIn: pendingView(deps.signIns.pending(key, id)),
						shared: person?.shared ?? false,
						gone: listed !== undefined && !person,
					};
				}),
			};
		});
		return [...folders, ...servers];
	});

	const sourceById = (id: string) =>
		sources.pipe(
			Effect.flatMap((all) => {
				const s = all.find((x) => x.id === id);
				return s ? Effect.succeed(s) : Effect.fail(nothing("source"));
			}),
		);

	// ── Home ──

	const problems = Effect.gen(function* () {
		const out: Problem[] = [...(yield* notices)];
		const cache = yield* deps.cache.get;
		for (const x of Object.values(cache.conflicts ?? {})) {
			out.push({
				id: `conflict:${x.id}`,
				kind: "conflict",
				text: `${x.title} — ${x.profile ? `${x.profile.name}'s` : "its"} ${x.kind === "card" ? "memory card" : "save"} changed here and on the server`,
				action: "Resolve",
				target: `game:${x.externalId}`,
			});
		}
		for (const s of yield* sources) {
			if (s.kind !== "server" || !s.enabled) continue;
			if (!s.signedIn) {
				out.push({
					id: `signin:${s.id}`,
					kind: "signin",
					text: `${s.name} isn't signed in yet`,
					action: "Sign in",
					target: `source:${s.id}`,
				});
			} else if (!s.downloadFolder) {
				out.push({
					id: `folder:${s.id}`,
					kind: "source",
					text: `${s.name} needs a folder for its downloads`,
					action: "Choose",
					target: `source:${s.id}`,
				});
			} else if (s.error) {
				out.push({
					id: `error:${s.id}`,
					kind: "source",
					text: `${s.name} didn't answer — ${s.error}`,
					action: "Test",
					target: `source:${s.id}`,
				});
			}
		}
		const savesGrant = (yield* deps.sync.requests).saves;
		if (savesGrant === "pending" || savesGrant === "denied") {
			out.push({
				id: "saves-grant",
				kind: "access",
				text:
					savesGrant === "pending"
						? "Saves wait for your OK in the console, under Library → Sources"
						: "Saves don't sync: the console turned the request down. Allow it under Library → Sources",
				action: null,
				target: null,
			});
		}
		const access = yield* deps.sync.access;
		const waiting = Object.values(access).filter((o) => o === "pending").length;
		if (waiting > 0) {
			out.push({
				id: "access",
				kind: "access",
				text: `${waiting} folder${waiting > 1 ? "s wait" : " waits"} for your OK in the console, under Library → Sources`,
				action: null,
				target: null,
			});
		}
		out.push(...folderNotices(yield* config, access, yield* deps.sync.unread));
		for (const s of yield* systems.pipe(
			Effect.orElseSucceed((): SystemView[] => []),
		)) {
			const choice = s.emulators.find((e) => e.id === s.emulator);
			if (!choice?.copy) {
				const offered = choice?.offered
					? choice
					: s.emulators.find((e) => e.offered);
				out.push({
					id: `emulator:${s.id}`,
					kind: "emulator",
					text:
						choice?.request === "pending"
							? `${s.name} — ${choice.name} waits for your OK in the console, under Library → Sources`
							: offered
								? `${s.name} — ${s.games} game${s.games > 1 ? "s have" : " has"} no emulator`
								: `${s.name} — ${s.games} game${s.games > 1 ? "s have" : " has"} no emulator, and this host can't install one${choice?.noInstall ? `: ${choice.noInstall}` : ""}`,
					action:
						choice?.request !== "pending" && offered
							? `Ask to install ${offered.name}`
							: null,
					target:
						choice?.request !== "pending" && offered
							? `install:${s.id}:${offered.id}`
							: `system:${s.id}`,
				});
			} else if (s.firmware === "missing" || s.firmware === "wrong") {
				out.push({
					id: `firmware:${s.id}`,
					kind: "firmware",
					text:
						s.firmware === "wrong"
							? `${s.name} — the firmware here isn't a known good dump`
							: `${s.name} needs ${s.firmwareNote ?? "its firmware"}`,
					action: "Details",
					target: `system:${s.id}`,
				});
			}
		}
		return out;
	});

	const homeGroup = HttpApiBuilder.group(RomManagerApi, "home", (h) =>
		h
			.handle("get", () =>
				Effect.gen(function* () {
					const all = yield* rows;
					const st = yield* deps.sync.engine.status;
					return {
						problems: yield* problems,
						sources: yield* sources,
						games: all.filter(
							(r) => r.state !== "skipped" && r.state !== "hidden",
						).length,
						systems: new Set(all.map((r) => r.system)).size,
						syncing: st.syncing,
						lastSync: nul(st.lastSync?.at),
					};
				}),
			)
			.handle("activity", ({ query }) =>
				Effect.sync(() =>
					deps.activity
						.list(query.before ? Number(query.before) : undefined)
						.map(
							(l): ActivityLine => ({
								at: l.at,
								text: l.text,
								level: l.level,
								game: nul(l.game),
							}),
						),
				),
			)
			.handle("status", () => deps.sync.status)
			.handle("sync", () =>
				deps.sync.engine.sync("manual").pipe(
					Effect.mapError((e) => new SyncFailed({ message: String(e) })),
					Effect.flatMap((outcome) =>
						outcome._tag === "AlreadyRunning"
							? Effect.fail(new SyncInProgress())
							: Effect.succeed(outcome.report),
					),
				),
			),
	);

	const gamesGroup = HttpApiBuilder.group(RomManagerApi, "games", (h) =>
		h
			.handle("list", ({ query }) =>
				Effect.gen(function* () {
					const all = yield* rows;
					const q = query.q?.trim().toLowerCase();
					const hit = all.filter(
						(r) =>
							(!q || r.title.toLowerCase().includes(q)) &&
							(!query.system || r.system === query.system) &&
							(!query.source || r.source === query.source) &&
							(!query.state || r.state === query.state),
					);
					const offset = Math.max(0, Number(query.offset ?? 0) || 0);
					const limit = Math.min(
						500,
						Math.max(1, Number(query.limit ?? 100) || 100),
					);
					const systems = new Map<
						string,
						{ id: string; name: string; games: number }
					>();
					for (const r of all) {
						const s = systems.get(r.system) ?? {
							id: r.system,
							name: r.systemName,
							games: 0,
						};
						s.games++;
						systems.set(r.system, s);
					}
					return {
						total: hit.length,
						items: hit.slice(offset, offset + limit),
						systems: [...systems.values()].sort((a, b) =>
							a.name.localeCompare(b.name),
						),
						sources: [...new Set(all.map((r) => r.source))].filter(Boolean),
						problems: yield* notices,
					};
				}),
			)
			.handle("get", ({ params }) =>
				gameView(params.id).pipe(
					Effect.catchTag("ActionFailed", () => Effect.fail(nothing("game"))),
				),
			)
			.handle("patch", ({ params, payload }) =>
				Effect.gen(function* () {
					yield* patchGame(params.id, payload);
					yield* deps.sync.engine.sync("manual").pipe(Effect.ignore);
					return yield* gameView(params.id);
				}),
			)
			.handle("resolve", ({ params, payload }) =>
				Effect.gen(function* () {
					const c = (yield* deps.cache.get).conflicts?.[params.id];
					if (!c) return yield* Effect.fail(nothing("conflict"));
					const sd = yield* deps
						.saveDeps(c.externalId, c.profile)
						.pipe(Effect.mapError((e) => fail(e.message)));
					yield* resolveConflict(c, payload.keep, sd).pipe(
						Effect.mapError((e) => fail(e.message)),
					);
				}),
			),
	);

	const systemsGroup = HttpApiBuilder.group(RomManagerApi, "systems", (h) =>
		h
			.handle("list", () => systems)
			.handle("platforms", () =>
				registry.pipe(
					Effect.map((reg) =>
						[...reg.platforms.values()]
							.map((p) => ({ id: p.id, name: p.name }))
							.sort((a, b) => a.name.localeCompare(b.name)),
					),
				),
			)
			.handle("patch", ({ params, payload }) =>
				Effect.gen(function* () {
					yield* edit(deps.config, (raw) => {
						const all = { ...(raw.platformLaunch ?? {}) };
						const cur = { ...(all[params.id] ?? {}) } as Record<
							string,
							unknown
						>;
						for (const k of ["emulator", "core", "extraArgs"] as const) {
							const v = payload[k];
							if (v === undefined) continue;
							if (v === null || v === "") delete cur[k];
							else cur[k] = v;
						}
						if (!cur.emulator) delete all[params.id];
						else all[params.id] = cur as never;
						return { ...raw, platformLaunch: all };
					}).pipe(Effect.mapError((e) => fail(String(e))));
					yield* deps.sync.engine.sync("manual").pipe(Effect.ignore);
					const s = (yield* systems).find((x) => x.id === params.id);
					return s ? s : yield* Effect.fail(nothing("system"));
				}),
			)
			.handle("install", ({ payload }) =>
				deps.host
					.request("POST", "/plugin-access/requests", {
						paths: [],
						emulators: [payload.emulator],
						cores: [],
						reason: "ROM Manager: games in the library need it",
					})
					.pipe(
						Effect.map((v) => ({
							outcome: String(
								(Array.isArray(v) ? (v[0] as { outcome?: unknown }) : undefined)
									?.outcome ?? "pending",
							),
						})),
						Effect.mapError((e) =>
							fail(`The host didn't take the request — ${e.message}`),
						),
					),
			),
	);

	const sourcesGroup = HttpApiBuilder.group(RomManagerApi, "sources", (h) =>
		h
			.handle("list", () => sources)
			.handle("add", ({ payload }) =>
				Effect.gen(function* () {
					const value = payload.value.trim();
					if (payload.kind === "server" && !baseUrl(value)) {
						return yield* Effect.fail(
							fail(
								"That isn't a server address. It starts with http:// or https://.",
							),
						);
					}
					if (payload.kind === "folder" && !path.isAbsolute(value)) {
						return yield* Effect.fail(
							fail(
								"Name the whole folder, starting from the top (/ or a drive).",
							),
						);
					}
					yield* edit(deps.config, (raw) =>
						payload.kind === "folder"
							? addFolder(raw, value, payload.platform ?? null)
							: addServer(raw, value),
					).pipe(Effect.mapError((e) => fail(String(e))));
					if (payload.kind === "folder") {
						yield* requestAccess([value], "ROM Manager").pipe(
							Effect.provideService(HostClient, deps.host),
						);
					}
					yield* resync;
					const all = yield* sources;
					const last = all.filter((s) => s.kind === payload.kind).at(-1);
					return last
						? last
						: yield* Effect.fail(fail("The source wasn't added."));
				}),
			)
			.handle("patch", ({ params, payload }) =>
				Effect.gen(function* () {
					const at = parseId(params.id);
					if (!at) return yield* Effect.fail(nothing("source"));
					yield* edit(deps.config, (raw) => {
						if (at.kind === "folder") {
							const roots = [...(raw.roots ?? [])];
							const r = roots[at.n];
							if (!r) return raw;
							if (payload.platform !== undefined) {
								const { platform: _p, ...rest } = r;
								roots[at.n] = payload.platform
									? { ...rest, platform: payload.platform }
									: rest;
							}
							return { ...raw, roots };
						}
						const list = [...(raw.sources ?? [])];
						const s = list[at.n];
						if (!s) return raw;
						const next: Record<string, unknown> = { ...s };
						for (const k of ["downloadFolder", "libraryFolder"] as const) {
							const v = payload[k];
							if (v === undefined) continue;
							if (v === null || v.trim() === "") delete next[k];
							else next[k] = v.trim();
						}
						for (const k of ["enabled", "saves", "allVersions"] as const) {
							if (payload[k] !== undefined) next[k] = payload[k];
						}
						if (payload.collections?.length)
							next.collections = payload.collections;
						else if (payload.collections) delete next.collections;
						if (payload.token !== undefined) {
							next.token = payload.token.trim();
							delete next.deviceId;
							delete next.user;
						}
						list[at.n] = next as never;
						return { ...raw, sources: list };
					}).pipe(Effect.mapError((e) => fail(String(e))));
					const wants = [
						...(payload.downloadFolder
							? [{ path: payload.downloadFolder.trim(), write: true }]
							: []),
						...(payload.libraryFolder ? [payload.libraryFolder.trim()] : []),
					];
					if (wants.length > 0) {
						yield* requestAccess(wants, "ROM Manager").pipe(
							Effect.provideService(HostClient, deps.host),
						);
					}
					yield* resync;
					return yield* sourceById(params.id);
				}),
			)
			.handle("remove", ({ params }) =>
				Effect.gen(function* () {
					const at = parseId(params.id);
					if (!at) return yield* Effect.fail(nothing("source"));
					yield* edit(deps.config, (raw) =>
						at.kind === "folder"
							? {
									...raw,
									roots: (raw.roots ?? []).filter((_, i) => i !== at.n),
								}
							: {
									...raw,
									sources: (raw.sources ?? []).filter((_, i) => i !== at.n),
								},
					).pipe(Effect.mapError(() => nothing("source")));
					yield* resync;
				}),
			)
			.handle("test", ({ params }) =>
				Effect.gen(function* () {
					const at = parseId(params.id);
					const c = yield* config;
					if (at?.kind === "folder") {
						const dir = c.roots[at.n]?.dir;
						if (!dir) return yield* Effect.fail(nothing("source"));
						const seen = yield* deps.sync
							.folderOf(dir)
							.stat(dir)
							.pipe(Effect.result);
						const ok = seen._tag === "Success" && seen.success?.kind === "dir";
						const reason =
							seen._tag === "Failure" &&
							seen.failure._tag === "FolderUnreachable"
								? seen.failure.reason
								: undefined;
						return {
							ok,
							version: null,
							text: ok
								? "ROM Manager can read this folder."
								: reason === "signed_out"
									? "ROM Manager can't open this folder while nobody is signed in on the host."
									: reason === "offline"
										? "ROM Manager can't open this folder — the share didn't answer. Check the server, then test again."
										: "ROM Manager can't see this folder yet. Allow it in the console.",
						};
					}
					const s = at ? c.sources[at.n] : undefined;
					const b = s ? baseUrl(s.url) : undefined;
					if (!s || !b) return yield* Effect.fail(nothing("source"));
					const client = makeClient(b, s.token);
					const version = yield* Effect.tryPromise(() =>
						client.heartbeat(),
					).pipe(Effect.result);
					if (version._tag === "Failure") {
						return {
							ok: false,
							version: null,
							text: `${b} didn't answer — ${String(version.failure)}`,
						};
					}
					if (!s.token.trim()) {
						return {
							ok: true,
							version: version.success || null,
							text: `RomM ${version.success} answers. Sign in next.`,
						};
					}
					const me = yield* Effect.tryPromise(() => client.me()).pipe(
						Effect.result,
					);
					return me._tag === "Success"
						? {
								ok: true,
								version: version.success || null,
								text: `RomM ${version.success}, signed in as ${me.success}.`,
							}
						: {
								ok: false,
								version: version.success || null,
								text: "RomM answers but didn't accept this host's sign-in. Sign in again.",
							};
				}),
			)
			.handle("collections", ({ params }) =>
				Effect.gen(function* () {
					const at = parseId(params.id);
					const s =
						at?.kind === "server" ? (yield* config).sources[at.n] : undefined;
					const b = s ? baseUrl(s.url) : undefined;
					if (!s || !b) return yield* Effect.fail(nothing("source"));
					return yield* Effect.tryPromise({
						try: () => makeClient(b, s.token).collections(),
						catch: (e) =>
							fail(
								e instanceof RommError
									? e.message
									: `${b} didn't answer — ${String(e)}`,
							),
					});
				}),
			)
			.handle("signIn", ({ params }) =>
				Effect.gen(function* () {
					const at = parseId(params.id);
					const c = yield* config;
					const s = at?.kind === "server" ? c.sources[at.n] : undefined;
					if (!s) return yield* Effect.fail(nothing("source"));
					yield* deps.signIns
						.start(s.url)
						.pipe(Effect.mapError((e) => fail(e.message)));
					return yield* sourceById(params.id);
				}),
			)
			.handle("accountSignIn", ({ params }) =>
				Effect.gen(function* () {
					const at = parseId(params.id);
					const s =
						at?.kind === "server" ? (yield* config).sources[at.n] : undefined;
					// Someone who never played is known to the host only.
					const name =
						(yield* deps.cache.get).profiles?.[params.profile] ??
						(yield* listedPeople)?.find((x) => x.id === params.profile)?.name;
					if (!s || !name) return yield* Effect.fail(nothing("account"));
					yield* deps.signIns
						.start(s.url, { id: params.profile, name })
						.pipe(Effect.mapError((e) => fail(e.message)));
					return yield* sourceById(params.id);
				}),
			)
			.handle("accountSignOut", ({ params }) =>
				Effect.gen(function* () {
					const at = parseId(params.id);
					const s =
						at?.kind === "server" ? (yield* config).sources[at.n] : undefined;
					const b = s ? baseUrl(s.url) : undefined;
					if (!b) return yield* Effect.fail(nothing("source"));
					yield* patchAccount(
						deps.config,
						serverKey(b),
						params.profile,
						null,
					).pipe(Effect.mapError((e) => fail(String(e))));
					return yield* sourceById(params.id);
				}),
			),
	);

	const settingsView = Effect.gen(function* () {
		const c = yield* config;
		return {
			watch: c.sync.watch,
			custom: (c.emulators ?? []).map((e) => ({
				id: e.id,
				name: e.name,
				template: e.template,
				supportsArchives: e.supportsArchives,
			})),
			paths: { config: deps.config.path, cache: deps.cache.path },
		};
	});

	const settingsGroup = HttpApiBuilder.group(RomManagerApi, "settings", (h) =>
		h
			.handle("get", () => settingsView)
			.handle("patch", ({ payload }) =>
				Effect.gen(function* () {
					yield* edit(deps.config, (raw) => ({
						...raw,
						...(payload.watch !== undefined
							? { sync: { ...raw.sync, watch: payload.watch } }
							: {}),
						...(payload.custom !== undefined
							? { emulators: [...payload.custom] }
							: {}),
					})).pipe(Effect.mapError((e) => fail(String(e))));
					yield* resync;
					return yield* settingsView;
				}),
			),
	);

	const activityStream = Stream.callback<ActivityLine>((queue) =>
		Effect.acquireRelease(
			Effect.sync(() =>
				deps.activity.listen((l) => {
					Queue.offerUnsafe(queue, {
						at: l.at,
						text: l.text,
						level: l.level,
						game: nul(l.game),
					});
				}),
			),
			(off) => Effect.sync(off),
		),
	);

	return Layer.mergeAll(
		HttpApiBuilder.layer(RomManagerApi).pipe(
			Layer.provide(
				Layer.mergeAll(
					homeGroup,
					gamesGroup,
					systemsGroup,
					sourcesGroup,
					settingsGroup,
				),
			),
			Layer.provide(httpApiEnv),
		),
		sseRoute(EVENTS_PATH, deps.sync.statusChanges, { event: EVENTS_EVENT }),
		sseRoute(ACTIVITY_PATH, activityStream, { event: "activity" }),
	);
};
