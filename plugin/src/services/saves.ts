// A RomM title's saves, kept on its server. Before a launch the server's newer copies come down;
// after the game exits what changed goes up. The host moves the files (hermir lists, packs and
// restores each save unit); RomM decides which side is newer, per ROM and slot, from what each
// device last synced; a save both sides changed waits for the person to pick one. Cards every
// game shares go to RomM's memory-card store; states upload and only download where none is.
import * as fs from "node:fs";
import * as path from "node:path";
import { Effect } from "effect";
import type { RommClient, RommSave } from "../domain/romm/client.js";
import { RommError } from "../domain/romm/client.js";
import {
	type Anchor,
	decideCardPull,
	decideCardPush,
	guard,
	ownSaves,
	report,
	stampOf,
} from "../domain/romm/sync.js";
import { sameSave } from "../domain/romm/tar.js";
import { unzipFirst, zipOne } from "../domain/romm/zip.js";
import type { Activity } from "./activity.js";
import type { Conflict } from "./cache.js";
import type { HostEmulators, HostUnit, SaveKind } from "./host.js";
import type { CacheLike } from "./romm.js";

/** A person on the host, as a game event names them. */
export interface Profile {
	readonly id: string;
	readonly name: string;
}

/** One RomM title about to play, or just played. */
export interface SaveSession {
	readonly externalId: string;
	readonly title: string;
	readonly romId: number;
	readonly server: string;
	readonly emulator: string;
	readonly platform: string;
	/** The game's folder, for an emulator that saves beside its games. */
	readonly game?: string;
	/** The person, when it plays on another seat than the owner's: their units and account. */
	readonly profile?: Profile;
}

/**
 * `game.profile` as the host sends it (`{ id, display_name }`). Read off the payload, since the
 * kit's types may not name it yet. The id names a folder, so only a plain word is one.
 */
export const profileOf = (game: unknown): Profile | undefined => {
	const p = (game as { profile?: Record<string, unknown> | null } | null)
		?.profile;
	if (typeof p?.id !== "string" || !/^[A-Za-z0-9_-]+$/.test(p.id))
		return undefined;
	const name = p.display_name ?? p.name;
	return { id: p.id, name: typeof name === "string" && name ? name : p.id };
};

/** The person a game event plays as when its `seat` is another than the owner's. */
export const seatProfile = (ev: { readonly game: unknown }) => {
	const seat = (ev as { seat?: unknown }).seat;
	return typeof seat === "string" && seat !== ""
		? profileOf(ev.game)
		: undefined;
};

/** The key of a title's saves in `armed` and the cache: the owner's is the bare external id. */
export const saveKey = (s: Pick<SaveSession, "externalId" | "profile">) =>
	s.profile ? `${s.profile.id}/${s.externalId}` : s.externalId;

const whose = (s: SaveSession) => (s.profile ? `${s.profile.id}/` : "");

export type SavesClient = Pick<
	RommClient,
	| "negotiate"
	| "saveContent"
	| "putSave"
	| "saves"
	| "bytes"
	| "slotHistory"
	| "memoryCards"
	| "createMemoryCard"
	| "cardVersions"
	| "cardContent"
	| "putCardVersion"
	| "states"
	| "putState"
	| "stateContent"
	| "played"
	| "playing"
>;

export interface SaveDeps {
	readonly host: HostEmulators;
	readonly client: SavesClient;
	readonly deviceId: string;
	readonly cache: CacheLike;
	/** This plugin's state folder, as the plugin sees it. */
	readonly stateDir: string;
	readonly activity: Activity;
}

/** Where the host packs units for us and takes them back: a seat's in its own subfolder. */
const outOf = (s: SaveSession) =>
	s.profile ? `saves/out/${s.profile.id}` : "saves/out";
const inOf = (s: SaveSession) =>
	s.profile ? `saves/in/${s.profile.id}` : "saves/in";

/** A file name a server gave that is safe to write in our own folder. */
const plain = (name: string) =>
	name !== "" &&
	!name.includes("/") &&
	!name.includes("\\") &&
	name !== "." &&
	name !== ".." &&
	!name.startsWith(".");

const keyOf = (u: { kind: string; name: string }) => `${u.kind}/${u.name}`;
const md5Key = (s: SaveSession, u: HostUnit) =>
	`${whose(s)}${s.emulator}/${u.kind}/${u.name}@${stampOf(u)}`;
const cardKey = (s: SaveSession, name: string) =>
	`${whose(s)}${s.server}/${s.emulator}/${name}`;

/** The sessions under way, by `saveKey`. */
const armed = new Map<
	string,
	{ session: SaveSession; before: Map<string, string>; startedAt: Date }
>();

const status = (e: unknown) => (e instanceof RommError ? e.status : undefined);

/** The units now, or none when the host has no copy to read. */
const unitsOf = (s: SaveSession, deps: SaveDeps) =>
	deps.host
		.units(s.emulator, s.platform, s.game, s.profile?.id)
		.pipe(Effect.orElseSucceed((): HostUnit[] => []));

/**
 * MD5 for each unit that needs one: from the cache for a stamp seen before, else packed by the
 * host now. The packed files stay in the person's `saves/out` for an upload that follows.
 */
const hashes = (
	s: SaveSession,
	units: ReadonlyArray<HostUnit>,
	deps: SaveDeps,
) =>
	Effect.gen(function* () {
		const known = (yield* deps.cache.get).md5s ?? {};
		const out = new Map<string, string>();
		const todo = units.filter((u) => {
			const hit = known[md5Key(s, u)];
			if (hit) out.set(keyOf(u), hit);
			return !hit;
		});
		if (todo.length > 0) {
			const done = yield* deps.host
				.exportUnits(
					s.emulator,
					{
						platform: s.platform,
						...(s.game ? { game: s.game } : {}),
						units: todo.map((u) => ({ kind: u.kind, name: u.name })),
						dir: outOf(s),
					},
					s.profile?.id,
				)
				.pipe(Effect.orElseSucceed(() => []));
			for (const e of done) out.set(keyOf(e), e.md5);
			yield* deps.cache
				.update((c) => {
					const md5s = { ...c.md5s };
					for (const u of todo) {
						const h = out.get(keyOf(u));
						if (h) md5s[md5Key(s, u)] = h;
					}
					return { ...c, md5s };
				})
				.pipe(Effect.ignore);
		}
		return out;
	});

/** The bytes of a unit packed into the person's `saves/out`, packing it first when it isn't there. */
const packed = (s: SaveSession, u: HostUnit, deps: SaveDeps) =>
	Effect.gen(function* () {
		const file = path.join(deps.stateDir, outOf(s), u.name);
		if (!fs.existsSync(file)) {
			yield* deps.host.exportUnits(
				s.emulator,
				{
					platform: s.platform,
					...(s.game ? { game: s.game } : {}),
					units: [{ kind: u.kind, name: u.name }],
					dir: outOf(s),
				},
				s.profile?.id,
			);
		}
		return new Uint8Array(fs.readFileSync(file));
	});

/** Puts `bytes` where the emulator keeps the unit; the unit's new stamp, or why not. */
const restore = (
	s: SaveSession,
	deps: SaveDeps,
	kinds: ReadonlyArray<SaveKind>,
	name: string,
	bytes: Uint8Array,
	others: ReadonlyArray<string>,
) =>
	Effect.gen(function* () {
		if (!plain(name))
			return { ok: false as const, note: "its name isn't a plain file name" };
		const dir = path.join(deps.stateDir, inOf(s));
		fs.mkdirSync(dir, { recursive: true });
		fs.writeFileSync(path.join(dir, name), bytes);
		const steps = yield* deps.host.importUnits(
			s.emulator,
			{
				platform: s.platform,
				...(s.game ? { game: s.game } : {}),
				units: kinds.map((kind) => ({
					kind,
					name,
					file: `${inOf(s)}/${name}`,
				})),
				others,
			},
			s.profile?.id,
		);
		fs.rmSync(path.join(dir, name), { force: true });
		const step = steps[0];
		if (step?.outcome !== "applied") {
			return {
				ok: false as const,
				note: step?.note ?? "the host didn't place it",
			};
		}
		const now = (yield* unitsOf(s, deps)).find((u) => u.name === name);
		return { ok: true as const, stamp: now ? stampOf(now) : "" };
	});

const setAnchor = (deps: SaveDeps, s: SaveSession, slot: string, a: Anchor) =>
	deps.cache
		.update((c) => ({
			...c,
			saveAnchors: {
				...c.saveAnchors,
				[saveKey(s)]: { ...c.saveAnchors?.[saveKey(s)], [slot]: a },
			},
		}))
		.pipe(Effect.ignore);

const addConflict = (
	deps: SaveDeps,
	s: SaveSession,
	slot: string,
	kind: Conflict["kind"],
	serverAt?: string,
	localAt?: string,
) =>
	deps.cache
		.update((c) => {
			const id = `${saveKey(s)}|${slot}`;
			return {
				...c,
				conflicts: {
					...c.conflicts,
					[id]: {
						id,
						externalId: s.externalId,
						title: s.title,
						slot,
						emulator: s.emulator,
						platform: s.platform,
						romId: s.romId,
						server: s.server,
						...(s.game ? { game: s.game } : {}),
						kind,
						...(serverAt ? { serverAt } : {}),
						...(localAt ? { localAt } : {}),
						at: Date.now(),
						...(s.profile ? { profile: s.profile } : {}),
					},
				},
			};
		})
		.pipe(
			Effect.andThen(
				Effect.sync(() =>
					deps.activity.add({
						level: "warn",
						game: s.externalId,
						text: `${s.title} — ${s.profile ? `${s.profile.name}'s` : "its"} save changed here and on the server; pick one under Home`,
					}),
				),
			),
			Effect.ignore,
		);

const clearConflict = (deps: SaveDeps, id: string) =>
	deps.cache
		.update((c) => {
			const { [id]: _gone, ...rest } = c.conflicts ?? {};
			return { ...c, conflicts: rest };
		})
		.pipe(Effect.ignore);

/**
 * Saves this plugin uploaded before slots existed sit on the server without one, which RomM never
 * pairs. Each is copied into the slot of its name once, as a copy no device synced, so every host
 * is offered it. A host that holds the same save already (compared file by file: the old plugin
 * wrote times into its tars) sends its own copy instead and counts as synced. A row in a save
 * channel has no slot either, but another client's sync owns it: it stays as it is.
 */
const adoptLegacy = (
	s: SaveSession,
	deps: SaveDeps,
	units: ReadonlyArray<HostUnit>,
	md5: ReadonlyMap<string, string>,
) =>
	Effect.gen(function* () {
		if ((yield* deps.cache.get).adopted?.[saveKey(s)]) return;
		const rows = yield* Effect.tryPromise(() => deps.client.saves(s.romId));
		const slotted = new Set(rows.flatMap((r) => (r.slot ? [r.slot] : [])));
		const legacy = rows.filter(
			(r: RommSave) =>
				!r.slot &&
				!r.channel_id &&
				(!r.emulator || r.emulator === s.emulator) &&
				r.download_path &&
				!slotted.has(r.file_name),
		);
		for (const r of legacy) {
			const theirs = yield* Effect.tryPromise(() =>
				deps.client.bytes(r.download_path ?? ""),
			);
			const unit = units.find(
				(u) => u.name === r.file_name && u.kind !== "state",
			);
			const mine = unit ? yield* packed(s, unit, deps) : undefined;
			if (unit && mine && sameSave(mine, theirs)) {
				const row = yield* Effect.tryPromise(() =>
					deps.client.putSave({
						romId: s.romId,
						emulator: s.emulator,
						slot: r.file_name,
						deviceId: deps.deviceId,
						bytes: mine,
					}),
				);
				yield* setAnchor(deps, s, r.file_name, {
					stamp: stampOf(unit),
					at: row.updated_at ?? new Date().toISOString(),
					md5: row.content_hash ?? md5.get(keyOf(unit)) ?? "",
				});
			} else {
				yield* Effect.tryPromise(() =>
					deps.client.putSave({
						romId: s.romId,
						emulator: s.emulator,
						slot: r.file_name,
						bytes: theirs,
					}),
				);
			}
		}
		yield* deps.cache
			.update((c) => ({
				...c,
				adopted: { ...c.adopted, [saveKey(s)]: true },
			}))
			.pipe(Effect.ignore);
	}).pipe(
		Effect.catch((e) =>
			Effect.logWarning(
				`saves: older saves of ${s.title} stay as they are — ${String(e)}`,
			),
		),
	);

const arm = (s: SaveSession, units: ReadonlyArray<HostUnit>) =>
	armed.set(saveKey(s), {
		session: s,
		before: new Map(units.map((u) => [keyOf(u), stampOf(u)])),
		startedAt: new Date(),
	});

/**
 * Before a launch: the server's newer saves come down. The session is armed first, so what is
 * played goes up afterwards even when the server didn't answer or the launch stopped waiting.
 */
export const pullSaves = (
	s: SaveSession,
	deps: SaveDeps,
): Effect.Effect<void> =>
	Effect.gen(function* () {
		let units = yield* unitsOf(s, deps);
		arm(s, units);
		let own = ownSaves(units);
		let anchors = (yield* deps.cache.get).saveAnchors?.[saveKey(s)] ?? {};
		let md5 = yield* hashes(
			s,
			own.filter((u) => anchors[u.name]?.stamp !== stampOf(u)),
			deps,
		);
		if (!(yield* deps.cache.get).adopted?.[saveKey(s)]) {
			yield* adoptLegacy(s, deps, own, md5);
			anchors = (yield* deps.cache.get).saveAnchors?.[saveKey(s)] ?? {};
		}
		const client = own.flatMap((u) => {
			const r = report(
				u,
				s.romId,
				s.emulator,
				anchors[u.name],
				md5.get(keyOf(u)),
			);
			return r ? [r] : [];
		});
		const plan = yield* Effect.tryPromise(() =>
			deps.client.negotiate(deps.deviceId, client, [s.romId]),
		);
		const slots = plan.operations.map((o) => o.slot ?? o.file_name);
		for (const op of plan.operations) {
			const slot = op.slot ?? op.file_name;
			const unit = own.find((u) => u.name === slot);
			const action = guard(op.action, {
				...(unit ? { unit } : {}),
				...(anchors[slot] ? { anchor: anchors[slot] } : {}),
				...(unit && md5.get(keyOf(unit)) ? { md5: md5.get(keyOf(unit)) } : {}),
				serverHash: op.server_content_hash ?? null,
				serverExists: op.save_id != null,
			});
			if (action === "conflict") {
				yield* addConflict(
					deps,
					s,
					slot,
					"save",
					op.server_updated_at ?? undefined,
					unit ? new Date(unit.modified).toISOString() : undefined,
				);
				continue;
			}
			if (action === "download" && op.save_id != null) {
				const bytes = yield* Effect.tryPromise(() =>
					deps.client.saveContent(op.save_id ?? 0, deps.deviceId),
				);
				const done = yield* restore(
					s,
					deps,
					["save", "memcard"],
					slot,
					bytes,
					slots,
				);
				if (done.ok) {
					yield* setAnchor(deps, s, slot, {
						stamp: done.stamp,
						at: op.server_updated_at ?? new Date().toISOString(),
						md5: op.server_content_hash ?? "",
					});
					deps.activity.add({
						level: "info",
						game: s.externalId,
						text: `${s.title} — save restored from RomM`,
					});
				} else {
					deps.activity.add({
						level: "info",
						game: s.externalId,
						text: `${s.title} — RomM's save waits: ${done.note}`,
					});
				}
				continue;
			}
			if (action === "upload" && unit) {
				yield* upload(s, deps, unit, md5.get(keyOf(unit)) ?? "");
				continue;
			}
			if (
				action === "no_op" &&
				unit &&
				!anchors[slot] &&
				op.server_updated_at
			) {
				const hash = md5.get(keyOf(unit));
				if (hash && hash === op.server_content_hash) {
					yield* setAnchor(deps, s, slot, {
						stamp: stampOf(unit),
						at: op.server_updated_at,
						md5: hash,
					});
				}
			}
		}
		yield* pullCards(s, deps, units);
		yield* pullStates(s, deps, units);
		units = yield* unitsOf(s, deps);
		own = ownSaves(units);
		md5 = new Map();
		arm(s, units);
		yield* Effect.tryPromise(() =>
			deps.client.playing(deps.deviceId, s.romId, true),
		).pipe(Effect.ignore);
	}).pipe(
		Effect.catch((e) =>
			Effect.sync(() =>
				deps.activity.add({
					level: "warn",
					game: s.externalId,
					text: `${s.title} — saves didn't sync before the game: ${String(e)}`,
				}),
			),
		),
	);

const upload = (
	s: SaveSession,
	deps: SaveDeps,
	unit: HostUnit,
	md5: string,
	overwrite = false,
) =>
	Effect.gen(function* () {
		const bytes = yield* packed(s, unit, deps);
		const row = yield* Effect.tryPromise(() =>
			deps.client.putSave({
				romId: s.romId,
				emulator: s.emulator,
				slot: unit.name,
				deviceId: deps.deviceId,
				bytes,
				overwrite,
			}),
		).pipe(Effect.result);
		if (row._tag === "Failure") {
			if (
				status(row.failure.cause ?? row.failure) === 409 ||
				status(row.failure) === 409
			) {
				yield* addConflict(
					deps,
					s,
					unit.name,
					"save",
					undefined,
					new Date(unit.modified).toISOString(),
				);
				return;
			}
			deps.activity.add({
				level: "warn",
				game: s.externalId,
				text: `${s.title} — save didn't upload, it stays here: ${String(row.failure)}`,
			});
			return;
		}
		yield* setAnchor(deps, s, unit.name, {
			stamp: stampOf(unit),
			at: row.success.updated_at ?? new Date().toISOString(),
			md5: row.success.content_hash ?? md5,
		});
		deps.activity.add({
			level: "info",
			game: s.externalId,
			text: `${s.title} — save sent to RomM`,
		});
	});

/** Shared memory cards: the server's newer version comes down when this host's is unchanged. */
const pullCards = (
	s: SaveSession,
	deps: SaveDeps,
	units: ReadonlyArray<HostUnit>,
) =>
	Effect.gen(function* () {
		const shared = units.filter((u) => u.shared);
		const cards = yield* Effect.tryPromise(() =>
			deps.client.memoryCards(s.emulator),
		);
		const anchors = (yield* deps.cache.get).cardAnchors ?? {};
		const names = new Set([
			...shared.map((u) => u.name),
			...cards.map((c) => c.name),
		]);
		for (const name of names) {
			const card = cards.find((c) => c.name === name);
			if (!card) continue;
			const latest = (yield* Effect.tryPromise(() =>
				deps.client.cardVersions(card.id),
			))[0];
			const local = shared.find((u) => u.name === name);
			const key = cardKey(s, name);
			const call = decideCardPull({
				...(local ? { local: stampOf(local) } : {}),
				...(latest ? { server: latest.id } : {}),
				...(anchors[key] ? { anchor: anchors[key] } : {}),
			});
			if (call === "conflict") {
				yield* addConflict(
					deps,
					s,
					name,
					"card",
					latest?.created_at ?? undefined,
				);
				continue;
			}
			if (call !== "pull" || !latest) continue;
			const zip = yield* Effect.tryPromise(() =>
				deps.client.cardContent(card.id),
			);
			const inner = unzipFirst(zip);
			if (!inner) continue;
			const done = yield* restore(
				s,
				deps,
				["memcard", "save"],
				name,
				inner.data,
				[],
			);
			if (!done.ok) continue;
			yield* deps.cache
				.update((c) => ({
					...c,
					cardAnchors: {
						...c.cardAnchors,
						[key]: { version: latest.id, stamp: done.stamp },
					},
				}))
				.pipe(Effect.ignore);
			deps.activity.add({
				level: "info",
				game: s.externalId,
				text: `${s.title} — memory card ${name} restored from RomM`,
			});
		}
	}).pipe(
		Effect.catch((e) =>
			Effect.logWarning(`saves: memory cards didn't sync — ${String(e)}`),
		),
	);

/** States: a server's state comes down only where this host has none of that name. */
const pullStates = (
	s: SaveSession,
	deps: SaveDeps,
	units: ReadonlyArray<HostUnit>,
) =>
	Effect.gen(function* () {
		const here = new Set(
			units.filter((u) => u.kind === "state").map((u) => u.name),
		);
		const rows = yield* Effect.tryPromise(() => deps.client.states(s.romId));
		for (const r of rows) {
			if (here.has(r.file_name) || (r.emulator && r.emulator !== s.emulator))
				continue;
			const bytes = yield* Effect.tryPromise(() =>
				deps.client.stateContent(r.id),
			);
			yield* restore(s, deps, ["state"], r.file_name, bytes, []);
		}
	}).pipe(
		Effect.catch((e) =>
			Effect.logWarning(`saves: states didn't sync — ${String(e)}`),
		),
	);

/**
 * After `game.exited`: what the person's session changed goes up, and the play time is reported.
 * Only that person's session: the owner's when `profile` is absent.
 */
export const pushSaves = (
	externalId: string,
	deps: SaveDeps,
	profile?: Profile,
): Effect.Effect<void> =>
	Effect.gen(function* () {
		const key = saveKey({ externalId, ...(profile ? { profile } : {}) });
		const a = armed.get(key);
		if (!a) return;
		armed.delete(key);
		const s = a.session;
		yield* Effect.tryPromise(() =>
			deps.client.played({
				deviceId: deps.deviceId,
				romId: s.romId,
				start: a.startedAt,
				end: new Date(),
			}),
		).pipe(Effect.ignore);
		yield* Effect.tryPromise(() =>
			deps.client.playing(deps.deviceId, s.romId, false),
		).pipe(Effect.ignore);
		const units = yield* unitsOf(s, deps);
		const changed = units.filter((u) => a.before.get(keyOf(u)) !== stampOf(u));
		if (changed.length === 0) return;
		const own = ownSaves(units);
		const ownChanged = ownSaves(changed);
		const anchors = (yield* deps.cache.get).saveAnchors?.[saveKey(s)] ?? {};
		const md5 = yield* hashes(
			s,
			own.filter((u) => anchors[u.name]?.stamp !== stampOf(u)),
			deps,
		);
		if (ownChanged.length > 0) {
			const client = own.flatMap((u) => {
				// A save written at the game's first start that this host never synced is reported
				// once it changed in a session: that is progress now.
				const r = report(
					{
						...u,
						written_at_start: ownChanged.includes(u)
							? false
							: u.written_at_start,
					},
					s.romId,
					s.emulator,
					anchors[u.name],
					md5.get(keyOf(u)),
				);
				return r ? [r] : [];
			});
			const plan = yield* Effect.tryPromise(() =>
				deps.client.negotiate(deps.deviceId, client, [s.romId]),
			);
			for (const op of plan.operations) {
				const slot = op.slot ?? op.file_name;
				const unit = ownChanged.find((u) => u.name === slot);
				if (!unit) continue;
				const action = guard(op.action, {
					unit,
					...(anchors[slot] ? { anchor: anchors[slot] } : {}),
					serverHash: op.server_content_hash ?? null,
					serverExists: op.save_id != null,
				});
				if (action === "upload") {
					yield* upload(s, deps, unit, md5.get(keyOf(unit)) ?? "");
				} else if (action === "conflict" || action === "download") {
					yield* addConflict(
						deps,
						s,
						slot,
						"save",
						op.server_updated_at ?? undefined,
						new Date(unit.modified).toISOString(),
					);
				}
			}
		}
		yield* pushCards(
			s,
			deps,
			changed.filter((u) => u.shared),
		);
		yield* pushStates(
			s,
			deps,
			changed.filter((u) => u.kind === "state"),
		);
	}).pipe(
		Effect.catch((e) =>
			Effect.sync(() =>
				deps.activity.add({
					level: "warn",
					game: externalId,
					text: `saves didn't sync after the game; they stay here until the next one: ${String(e)}`,
				}),
			),
		),
	);

const pushCards = (
	s: SaveSession,
	deps: SaveDeps,
	changed: ReadonlyArray<HostUnit>,
) =>
	Effect.gen(function* () {
		if (changed.length === 0) return;
		const cards = yield* Effect.tryPromise(() =>
			deps.client.memoryCards(s.emulator),
		);
		for (const unit of changed) {
			const key = cardKey(s, unit.name);
			const anchor = (yield* deps.cache.get).cardAnchors?.[key];
			const card =
				cards.find((c) => c.name === unit.name) ??
				(yield* Effect.tryPromise(() =>
					deps.client.createMemoryCard(s.emulator, unit.name),
				));
			const latest = (yield* Effect.tryPromise(() =>
				deps.client.cardVersions(card.id),
			))[0];
			if (
				decideCardPush({
					...(latest ? { server: latest.id } : {}),
					...(anchor ? { anchor } : {}),
				}) === "conflict"
			) {
				yield* addConflict(
					deps,
					s,
					unit.name,
					"card",
					latest?.created_at ?? undefined,
				);
				continue;
			}
			yield* pushCard(s, deps, unit, card.id);
		}
	}).pipe(
		Effect.catch((e) =>
			Effect.logWarning(`saves: memory cards didn't upload — ${String(e)}`),
		),
	);

const pushCard = (
	s: SaveSession,
	deps: SaveDeps,
	unit: HostUnit,
	cardId: number,
) =>
	Effect.gen(function* () {
		const bytes = yield* packed(s, unit, deps);
		const v = yield* Effect.tryPromise(() =>
			deps.client.putCardVersion(cardId, zipOne(unit.name, bytes), unit.name),
		);
		yield* deps.cache
			.update((c) => ({
				...c,
				cardAnchors: {
					...c.cardAnchors,
					[cardKey(s, unit.name)]: { version: v.id, stamp: stampOf(unit) },
				},
			}))
			.pipe(Effect.ignore);
		deps.activity.add({
			level: "info",
			game: s.externalId,
			text: `${s.title} — memory card ${unit.name} sent to RomM`,
		});
	});

const pushStates = (
	s: SaveSession,
	deps: SaveDeps,
	changed: ReadonlyArray<HostUnit>,
) =>
	Effect.gen(function* () {
		if (changed.length === 0) return;
		const rows = yield* Effect.tryPromise(() => deps.client.states(s.romId));
		for (const unit of changed) {
			const bytes = yield* packed(s, unit, deps);
			const row = rows.find((r) => r.file_name === unit.name);
			yield* Effect.tryPromise(() =>
				deps.client.putState(
					{ romId: s.romId, emulator: s.emulator, name: unit.name, bytes },
					row?.id,
				),
			);
		}
	}).pipe(
		Effect.catch((e) =>
			Effect.logWarning(`saves: states didn't upload — ${String(e)}`),
		),
	);

/**
 * The person's pick for a save both sides changed: `server` restores the server's newest copy
 * (this host's is kept in the host's backups); `host` sends this host's as the newest version
 * (the server's stays in its history). A seat's conflict is settled on that seat's copy, with
 * `deps` for that person's account.
 */
export const resolveConflict = (
	c: Conflict,
	keep: "server" | "host",
	deps: SaveDeps,
): Effect.Effect<void, Error> =>
	Effect.gen(function* () {
		const s: SaveSession = {
			externalId: c.externalId,
			title: c.title,
			romId: c.romId,
			server: c.server,
			emulator: c.emulator,
			platform: c.platform,
			...(c.game ? { game: c.game } : {}),
			...(c.profile ? { profile: c.profile } : {}),
		};
		const units = yield* unitsOf(s, deps);
		const unit = units.find((u) => u.name === c.slot);
		if (c.kind === "card") {
			const card = (yield* Effect.tryPromise(() =>
				deps.client.memoryCards(s.emulator),
			)).find((x) => x.name === c.slot);
			if (!card)
				return yield* Effect.fail(
					new Error("The card is no longer on the server."),
				);
			if (keep === "host") {
				if (!unit)
					return yield* Effect.fail(
						new Error("The card is no longer on this host."),
					);
				yield* pushCard(s, deps, unit, card.id);
			} else {
				const latest = (yield* Effect.tryPromise(() =>
					deps.client.cardVersions(card.id),
				))[0];
				const inner = unzipFirst(
					yield* Effect.tryPromise(() => deps.client.cardContent(card.id)),
				);
				if (!latest || !inner)
					return yield* Effect.fail(
						new Error("The server's card didn't download."),
					);
				const done = yield* restore(
					s,
					deps,
					["memcard", "save"],
					c.slot,
					inner.data,
					[],
				);
				if (!done.ok) return yield* Effect.fail(new Error(done.note));
				yield* deps.cache
					.update((x) => ({
						...x,
						cardAnchors: {
							...x.cardAnchors,
							[cardKey(s, c.slot)]: { version: latest.id, stamp: done.stamp },
						},
					}))
					.pipe(Effect.ignore);
			}
		} else if (keep === "host") {
			if (!unit)
				return yield* Effect.fail(
					new Error("The save is no longer on this host."),
				);
			const md5 = (yield* hashes(s, [unit], deps)).get(keyOf(unit)) ?? "";
			yield* upload(s, deps, unit, md5, true);
		} else {
			const newest = (yield* Effect.tryPromise(() =>
				deps.client.slotHistory(s.romId, c.slot),
			))[0];
			if (!newest)
				return yield* Effect.fail(
					new Error("The server no longer has this save."),
				);
			const bytes = yield* Effect.tryPromise(() =>
				deps.client.saveContent(newest.id, deps.deviceId),
			);
			const done = yield* restore(
				s,
				deps,
				["save", "memcard"],
				c.slot,
				bytes,
				[],
			);
			if (!done.ok) return yield* Effect.fail(new Error(done.note));
			yield* setAnchor(deps, s, c.slot, {
				stamp: done.stamp,
				at: newest.updated_at ?? new Date().toISOString(),
				md5: newest.content_hash ?? "",
			});
		}
		yield* clearConflict(deps, c.id);
		deps.activity.add({
			level: "info",
			game: c.externalId,
			text: `${c.title} — kept ${keep === "host" ? "this host's" : "the server's"} save`,
		});
	}).pipe(
		Effect.mapError((e) => (e instanceof Error ? e : new Error(String(e)))),
	);

/** Test seam. */
export const _armedForTests = armed;
