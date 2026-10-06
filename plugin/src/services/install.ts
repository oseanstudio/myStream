// The host's install, pause, cancel and remove for a RomM title (`POST /__install`), and each
// download's progress for its Downloads list and the clients' launch screen. A title's files live
// in `<download folder>/<platform>/<rom id>`; nothing outside that folder is ever removed.
import * as fs from "node:fs";
import * as path from "node:path";
import {
	type DownloadReporter,
	type DownloadRow,
	type InstallAsk,
	InstallRefused,
	NotMyTitle,
	type ServeUiInstall,
} from "@punktfunk/plugin-kit";
import { Effect } from "effect";
import { title } from "../domain/romm/candidates.js";
import {
	isComplete,
	type Layout,
	layoutOf,
	missing,
} from "../domain/romm/layout.js";
import type { Activity } from "./activity.js";
import {
	type CacheLike,
	type DownloadHooks,
	type HoldDeps,
	inFlight,
	type Job,
	markersFor,
	resolveRomm,
	sizeOf,
	startDownload,
} from "./romm.js";

export interface InstallDeps
	extends Pick<HoldDeps, "config" | "client" | "fetchImpl" | "registry"> {
	readonly cache: CacheLike;
	readonly activity?: Activity;
	readonly reporter: Pick<DownloadReporter, "set">;
	/** Sync again, so the title's entry says what is on disk now. */
	readonly resync: () => void;
	/** Ask the host to let this plugin write into a folder. */
	readonly requestWrite?: (path: string) => Effect.Effect<unknown>;
	/** Free bytes under a folder, or `undefined` when it can't tell. */
	readonly freeBytes?: (dir: string) => number | undefined;
}

const GB = 1e9;
const gb = (n: number) => `${(n / GB).toFixed(n >= 10 * GB ? 0 : 1)} GB`;

const freeBytesOf = (dir: string): number | undefined => {
	try {
		const s = fs.statfsSync(dir);
		return s.bavail * s.bsize;
	} catch {
		return undefined;
	}
};

/** Bytes still to fetch: missing files less what their `.part` already holds. */
const remaining = (layout: Layout): number =>
	missing(layout).reduce((n, f) => {
		let part = 0;
		try {
			part = fs.statSync(`${layout.dir}/${f.rel}.part`).size;
		} catch {}
		return n + Math.max(0, f.size - part);
	}, 0);

/** Why a download failed, as the end of "{title} didn't download — …". */
const why = (e: unknown): string => {
	const code = (e as { code?: unknown } | null)?.code;
	if (code === "ENOSPC") return "the download folder's disk is full";
	if (code === "EACCES" || code === "EPERM" || code === "EROFS") {
		return "ROM Manager can't write to the download folder";
	}
	return e instanceof Error ? e.message : String(e);
};

/** Remove a title's own folder, only when it lies under the download folder. */
const removeTitle = (layout: Layout, root: string) => {
	const rel = path.relative(root, layout.dir);
	if (!rel || rel.startsWith("..") || path.isAbsolute(rel)) {
		throw new Error(`${layout.dir} is not inside ${root}`);
	}
	fs.rmSync(layout.dir, { recursive: true, force: true });
};

const rowOf = (
	externalId: string,
	job: Job,
	state: DownloadRow["state"],
	error?: string,
): DownloadRow => ({
	externalId,
	state,
	doneBytes: job.bytes.done,
	...(job.bytes.total > 0 ? { totalBytes: job.bytes.total } : {}),
	...(job.phase ? { phase: job.phase } : {}),
	...(error ? { error } : {}),
});

export const makeInstall = (deps: InstallDeps): ServeUiInstall => {
	const refuse = (message: string) =>
		Effect.fail(new InstallRefused({ message }));

	/** The title behind an ask, its record and where its files go. */
	const target = (ask: InstallAsk) =>
		Effect.gen(function* () {
			const t = yield* resolveRomm(ask.externalId, deps).pipe(
				Effect.mapError((e) => new InstallRefused({ message: why(e) })),
			);
			if (!t) {
				return yield* Effect.fail(
					new NotMyTitle({ externalId: ask.externalId }),
				);
			}
			const rom = t.cached?.files?.length
				? t.cached
				: yield* Effect.tryPromise({
						try: () => t.client.romDetail(t.ref.romId),
						catch: () =>
							new InstallRefused({
								message:
									"RomM didn't answer for this title. Check the server, then try again.",
							}),
					});
			const registry = yield* deps.registry.pipe(
				Effect.mapError(
					() =>
						new InstallRefused({
							message: "The host didn't say which emulators it has. Try again.",
						}),
				),
			);
			const layout = layoutOf(rom, t.r.root, markersFor(registry, rom));
			if (!layout) {
				return yield* refuse(
					`${title(rom)}'s file names aren't safe to write.`,
				);
			}
			return { ...t, rom, layout, id: ask.externalId };
		});

	const hooks = (id: string, layout: Layout, root: string): DownloadHooks => ({
		progress: (job) => deps.reporter.set(rowOf(id, job, "downloading")),
		end: (job, error) => {
			if (job.stop === "pause") {
				deps.reporter.set(rowOf(id, job, "paused"));
			} else if (job.stop === "cancel") {
				removeTitle(layout, root);
				deps.reporter.set({ externalId: id, state: "cancelled", doneBytes: 0 });
			} else if (error) {
				deps.reporter.set(rowOf(id, job, "failed", why(error)));
			} else {
				deps.reporter.set(rowOf(id, job, "done"));
				deps.activity?.add({
					level: "info",
					game: id,
					text: `downloaded ${layout.target}`,
				});
				deps.resync();
			}
		},
	});

	return {
		start: (ask) =>
			Effect.gen(function* () {
				if (inFlight.has(ask.externalId)) return;
				const t = yield* target(ask);
				const total = sizeOf(t.layout);
				if (isComplete(t.layout)) {
					deps.reporter.set({
						externalId: t.id,
						state: "done",
						doneBytes: total,
						...(total > 0 ? { totalBytes: total } : {}),
					});
					deps.resync();
					return;
				}
				// Room and permission before the first byte: the player reads this sentence.
				try {
					fs.mkdirSync(t.layout.dir, { recursive: true });
				} catch {
					if (deps.requestWrite) yield* deps.requestWrite(t.r.root);
					return yield* refuse(
						`Allow ROM Manager to write to ${t.r.root} in the console (Library → Sources), then try again.`,
					);
				}
				const need = remaining(t.layout);
				const free = (deps.freeBytes ?? freeBytesOf)(t.r.root);
				if (free !== undefined && need > free) {
					return yield* refuse(
						`Not enough space in ${t.r.root}: it needs ${gb(need)} and ${gb(free)} is free.`,
					);
				}
				yield* Effect.logInfo(`romm: downloading ${title(t.rom)}`);
				const job = startDownload(
					t.id,
					t.client,
					t.rom,
					t.layout,
					hooks(t.id, t.layout, t.r.root),
				);
				deps.reporter.set(rowOf(t.id, job, "downloading"));
			}),

		pause: (ask) =>
			Effect.gen(function* () {
				const job = inFlight.get(ask.externalId);
				if (job) {
					job.stop = "pause";
					job.abort.abort();
					return;
				}
				// Nothing runs here (a restart): what is on disk is what a resume continues from.
				const t = yield* target(ask);
				const total = sizeOf(t.layout);
				deps.reporter.set({
					externalId: t.id,
					state: "paused",
					doneBytes: Math.max(0, total - remaining(t.layout)),
					...(total > 0 ? { totalBytes: total } : {}),
				});
			}),

		cancel: (ask) =>
			Effect.gen(function* () {
				const job = inFlight.get(ask.externalId);
				if (job) {
					job.stop = "cancel";
					job.abort.abort();
					yield* Effect.promise(() => job.done.catch(() => undefined));
					return;
				}
				const t = yield* target(ask);
				removeTitle(t.layout, t.r.root);
				deps.reporter.set({
					externalId: t.id,
					state: "cancelled",
					doneBytes: 0,
				});
			}),

		uninstall: (ask) =>
			Effect.gen(function* () {
				if (inFlight.has(ask.externalId)) {
					return yield* refuse(
						"It's still downloading. Cancel the download instead.",
					);
				}
				const t = yield* target(ask);
				const links = (yield* deps.cache.get).links ?? {};
				if (Object.values(links).some((l) => l.remote === t.id)) {
					return yield* refuse(
						`${title(t.rom)} plays from your own folder. ROM Manager only removes what it downloaded.`,
					);
				}
				if (!fs.existsSync(t.layout.dir)) {
					return yield* refuse(`${title(t.rom)} isn't downloaded.`);
				}
				removeTitle(t.layout, t.r.root);
				yield* Effect.logInfo(`romm: removed ${title(t.rom)}`);
				deps.resync();
			}),
	};
};
