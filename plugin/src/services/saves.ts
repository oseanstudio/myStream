// Saves for a RomM title, kept on the server. Before a launch the server's newer copies come
// down (a local copy is backed up first); a snapshot of the emulator's save folders is taken;
// when the game exits, what changed goes up. Both directions run a three-way call against the
// hash the last sync agreed on, so neither side is ever overwritten in silence: a conflict keeps
// the local file and says so in the log.
import * as fs from "node:fs";
import * as path from "node:path";
import type { Config } from "@rom-manager/contract";
import { Effect } from "effect";
import type { DetectedEmulator } from "../domain/emulators.js";
import { resolvePlatforms } from "../domain/platforms.js";
import { effectiveLaunch } from "../domain/reconcile.js";
import type { Rom, RommClient, RommSave } from "../domain/romm/client.js";
import { platformIdForSlug } from "../domain/romm/platforms.js";
import {
	type Anchor,
	changedUnits,
	contentHash,
	decidePull,
	decidePush,
	homesOf,
	realWalk,
	relOf,
	type SaveEnv,
	type SaveSpec,
	type Snapshot,
	saveSpec,
	snapshot,
	tarFolder,
	untar,
	type Walk,
} from "../domain/romm/saves.js";
import type { Cache } from "./cache.js";
import type { CacheLike } from "./romm.js";

export type SavesClient = Pick<
	RommClient,
	"saves" | "bytes" | "uploadSave" | "updateSave"
>;

export interface SaveSyncDeps {
	readonly config: Effect.Effect<Config, unknown>;
	readonly cache: CacheLike;
	readonly detect: Effect.Effect<ReadonlyArray<DetectedEmulator>>;
	readonly env: SaveEnv;
	readonly walk?: Walk;
	/**
	 * Ask the host for write access to a save folder; true when this plugin holds it already.
	 * Absent outside a sandbox, where every folder is the real one.
	 */
	readonly requestWrite?: (path: string) => Effect.Effect<boolean>;
}

/** What a launch armed: the spec and the snapshot to diff against at exit. */
interface Armed {
	readonly externalId: string;
	readonly romId: number;
	readonly emulator: string;
	readonly spec: SaveSpec;
	readonly before: Snapshot;
	readonly client: SavesClient;
}

const armed = new Map<string, Armed>();

/** The emulator a title launches with, as the reconcile decides it. */
export const emulatorFor = (
	config: Config,
	rom: Rom,
	externalId: string,
): string | undefined => {
	const platformId = platformIdForSlug(rom.platform_slug, rom.platform_fs_slug);
	const platform = platformId
		? resolvePlatforms(config.platforms).get(platformId)
		: undefined;
	if (!platform) return undefined;
	return effectiveLaunch(platform, config, config.gameOverrides[externalId])
		.emulator;
};

const anchorsOf = (
	cache: Cache,
	externalId: string,
): Record<string, Anchor & { at: string }> =>
	cache.saveSync?.[externalId] ?? {};

const setAnchor = (
	cacheStore: CacheLike,
	externalId: string,
	fileName: string,
	anchor: Anchor | undefined,
) =>
	cacheStore
		.update((c) => {
			const forTitle = { ...(c.saveSync?.[externalId] ?? {}) };
			if (anchor) {
				forTitle[fileName] = { ...anchor, at: new Date().toISOString() };
			} else {
				delete forTitle[fileName];
			}
			return { ...c, saveSync: { ...c.saveSync, [externalId]: forTitle } };
		})
		.pipe(Effect.ignore);

/** The unit's bytes and hash as they are on disk now, or `undefined` when absent. */
const readUnit = (
	spec: SaveSpec,
	fileName: string,
	walk: Walk,
):
	| {
			bytes: Uint8Array;
			hash: string;
			dest: string;
			kind: "file" | "folder";
			keep?: RegExp;
	  }
	| undefined => {
	for (const { root, rel, kind } of homesOf(spec, fileName)) {
		const dest = path.join(root.dir, ...rel.split("/"));
		if (!fs.existsSync(dest)) continue;
		const bytes =
			kind === "folder"
				? tarFolder(dest, walk, root.keep)
				: new Uint8Array(fs.readFileSync(dest));
		return { bytes, hash: contentHash(bytes), dest, kind, keep: root.keep };
	}
	return undefined;
};

/** Where a unit the server holds and we have never seen would go. */
const placeFor = (
	spec: SaveSpec,
	fileName: string,
): { dest: string; keep?: RegExp } | undefined => {
	const homes = homesOf(spec, fileName);
	// A root that exists is the emulator's real one; otherwise its default per-user place.
	const home = homes.find((h) => fs.existsSync(h.root.dir)) ?? homes.at(-1);
	return home
		? {
				dest: path.join(home.root.dir, ...home.rel.split("/")),
				keep: home.root.keep,
			}
		: undefined;
};

/** The files of a save folder that are the save: all of them, or the `keep` paths. */
const savedFiles = (dir: string, keep?: RegExp): string[] =>
	realWalk
		.list(dir)
		.map((f) => f.rel)
		.filter((rel) => !keep || keep.test(rel));

const backup = (dest: string, keep?: RegExp): void => {
	if (!fs.existsSync(dest)) return;
	const stamp = new Date().toISOString().replace(/[:.]/g, "-");
	const to = `${dest}.${stamp}.bak`;
	if (fs.statSync(dest).isDirectory()) {
		for (const rel of savedFiles(dest, keep)) {
			const copy = path.join(to, ...rel.split("/"));
			fs.mkdirSync(path.dirname(copy), { recursive: true });
			fs.copyFileSync(path.join(dest, ...rel.split("/")), copy);
		}
	} else fs.copyFileSync(dest, to);
};

const writeUnit = (
	dest: string,
	kind: "file" | "folder",
	bytes: Uint8Array,
	keep?: RegExp,
): void => {
	backup(dest, keep);
	if (kind === "folder") {
		// With `keep`, what sits beside the save (a title's DLC) stays.
		if (keep) {
			for (const rel of savedFiles(dest, keep)) {
				fs.rmSync(path.join(dest, ...rel.split("/")));
			}
		} else fs.rmSync(dest, { recursive: true, force: true });
		fs.mkdirSync(dest, { recursive: true });
		untar(bytes, dest);
	} else {
		fs.mkdirSync(path.dirname(dest), { recursive: true });
		fs.writeFileSync(dest, bytes);
	}
};

/** Only rows this plugin, or nobody in particular, wrote; another emulator's saves stay theirs. */
const ours = (rows: RommSave[], emulator: string): RommSave[] =>
	rows.filter((r) => !r.emulator || r.emulator === emulator);

/**
 * Before a launch. Pulls what the server has newer, then arms the session. Never fails the
 * launch: a server that is away means playing with the local saves.
 */
export const pullAndArm = (
	p: {
		externalId: string;
		rom: Rom;
		layoutDir: string;
		client: SavesClient;
	},
	deps: SaveSyncDeps,
): Effect.Effect<void> =>
	Effect.gen(function* () {
		const config = yield* deps.config.pipe(
			Effect.orElseSucceed(() => undefined),
		);
		if (!config) return;
		const emulator = emulatorFor(config, p.rom, p.externalId);
		if (!emulator) return;
		const det = (yield* deps.detect).find((d) => d.id === emulator);
		const spec = saveSpec(emulator, det, deps.env, p.layoutDir);
		if (!spec) {
			yield* Effect.logInfo(`saves: not synced for ${emulator} yet`);
			return;
		}
		const walk = deps.walk ?? realWalk;
		const rows = yield* Effect.tryPromise(() => p.client.saves(p.rom.id)).pipe(
			Effect.orElseSucceed((): RommSave[] => []),
		);
		const anchors = anchorsOf(yield* deps.cache.get, p.externalId);
		const writable = new Set<string>();
		for (const row of ours(rows, emulator)) {
			const local = readUnit(spec, row.file_name, walk);
			const call = decidePull({
				local: local?.hash,
				remote: { hash: row.content_hash ?? undefined, id: row.id },
				anchor: anchors[row.file_name],
			});
			if (call === "conflict") {
				yield* Effect.logWarning(
					`saves: ${row.file_name} changed here and on the server since the last sync — keeping the local one; the server's copy is untouched`,
				);
				continue;
			}
			if (call === "nothing") {
				if (
					local &&
					row.content_hash === local.hash &&
					!anchors[row.file_name]
				) {
					yield* setAnchor(deps.cache, p.externalId, row.file_name, {
						hash: local.hash,
						remoteId: row.id,
					});
				}
				continue;
			}
			const place = local ?? placeFor(spec, row.file_name);
			const dest = place?.dest;
			if (!dest || !row.download_path) continue;
			// A folder the host has not shared is not the real one in here: a write would land in
			// the sandbox and be gone with it. Only a granted folder takes a save.
			const root =
				spec.roots.find((r) => dest.startsWith(`${r.dir}/`))?.dir ??
				dest.replace(/[\\/][^\\/]*$/, "");
			if (deps.requestWrite && !writable.has(root)) {
				if (yield* deps.requestWrite(root)) {
					writable.add(root);
				} else {
					yield* Effect.logWarning(
						`saves: ${row.file_name} waits on the server — asked the host for ${root}; allow it under Library → Sources and it is restored at the next launch`,
					);
					continue;
				}
			}
			const bytes = yield* Effect.tryPromise(() =>
				p.client.bytes(row.download_path ?? ""),
			).pipe(Effect.orElseSucceed(() => undefined));
			if (!bytes) continue;
			const hash = contentHash(bytes);
			try {
				writeUnit(dest, relOf(row.file_name).kind, bytes, place?.keep);
			} catch (e) {
				yield* Effect.logWarning(
					`saves: couldn't place ${row.file_name} in ${root} — ${String(e)}`,
				);
				continue;
			}
			yield* setAnchor(deps.cache, p.externalId, row.file_name, {
				hash,
				remoteId: row.id,
			});
			yield* Effect.logInfo(`saves: restored ${row.file_name} from RomM`);
		}
		armed.set(p.externalId, {
			externalId: p.externalId,
			romId: p.rom.id,
			emulator,
			spec,
			before: snapshot(spec, walk),
			client: p.client,
		});
	});

/** After `game.exited`: what the session changed goes to the server, unless the server moved. */
export const pushAfterExit = (
	externalId: string,
	deps: Pick<SaveSyncDeps, "cache" | "walk">,
): Effect.Effect<void> =>
	Effect.gen(function* () {
		const a = armed.get(externalId);
		if (!a) return;
		armed.delete(externalId);
		const walk = deps.walk ?? realWalk;
		const { units, sharedTouched } = changedUnits(
			a.spec,
			a.before,
			snapshot(a.spec, walk),
		);
		if (sharedTouched.length > 0) {
			yield* Effect.logInfo(
				`saves: ${sharedTouched.join(", ")} holds every game's data and stays on this host`,
			);
		}
		if (units.length === 0) return;
		const rows = yield* Effect.tryPromise(() => a.client.saves(a.romId)).pipe(
			Effect.orElseSucceed((): RommSave[] | undefined => undefined),
		);
		if (!rows) {
			yield* Effect.logWarning(
				"saves: RomM didn't answer; this session's saves stay here until the next one",
			);
			return;
		}
		const anchors = anchorsOf(yield* deps.cache.get, externalId);
		for (const unit of units) {
			const local = readUnit(a.spec, unit.fileName, walk);
			if (!local) continue;
			const row = ours(rows, a.emulator).find(
				(r) => r.file_name === unit.fileName,
			);
			const call = decidePush({
				local: local.hash,
				remote: row
					? { hash: row.content_hash ?? undefined, id: row.id }
					: undefined,
				anchor: anchors[unit.fileName],
			});
			if (call === "nothing") continue;
			if (call === "conflict") {
				yield* Effect.logWarning(
					`saves: ${unit.fileName} also changed on the server since the last sync — kept here, not uploaded`,
				);
				continue;
			}
			const saved = yield* Effect.tryPromise(() =>
				row
					? a.client.updateSave(row.id, unit.fileName, local.bytes, local.hash)
					: a.client.uploadSave(
							a.romId,
							a.emulator,
							unit.fileName,
							local.bytes,
							local.hash,
						),
			).pipe(Effect.orElseSucceed(() => undefined));
			if (!saved) {
				yield* Effect.logWarning(
					`saves: ${unit.fileName} didn't upload; it stays here`,
				);
				continue;
			}
			yield* setAnchor(deps.cache, externalId, unit.fileName, {
				hash: local.hash,
				remoteId: saved.id,
			});
			yield* Effect.logInfo(`saves: ${unit.fileName} sent to RomM`);
		}
	});

/** Test seam. */
export const _armedForTests = armed;
