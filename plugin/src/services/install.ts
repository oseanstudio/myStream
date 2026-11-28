// The host's install, pause, cancel and remove for a RomM title (`POST /__install`), and each
// download's progress for its Downloads list and the clients' launch screen. A title's files live
// in `<download folder>/<platform>/<rom id>`; nothing outside that folder is ever removed. The
// download folder is reached through its `FolderFs`: the host's own for a network folder.
import * as path from "node:path";
import {
	type DownloadReporter,
	type DownloadRow,
	type FolderError,
	type FolderFs,
	FolderUnreachable,
	type InstallAsk,
	InstallRefused,
	localFolder,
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
	noSizes,
	type Sizes,
	sizesIn,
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
	extends Pick<
		HoldDeps,
		"config" | "client" | "fetchImpl" | "registry" | "folderOf"
	> {
	readonly cache: CacheLike;
	readonly activity?: Activity;
	readonly reporter: Pick<DownloadReporter, "set">;
	/** Sync again, so the title's entry says what is on disk now. */
	readonly resync: () => void;
	/** Ask the host to let this plugin write into a folder. */
	readonly requestWrite?: (path: string) => Effect.Effect<unknown>;
}

const GB = 1e9;
const gb = (n: number) => `${(n / GB).toFixed(n >= 10 * GB ? 0 : 1)} GB`;

/** Bytes still to fetch: missing files less what their `.part` already holds. */
const remaining = (layout: Layout, sizes: Sizes): number =>
	missing(layout, sizes).reduce(
		(n, f) =>
			n +
			Math.max(
				0,
				f.size - (sizes(path.join(layout.dir, `${f.rel}.part`)) ?? 0),
			),
		0,
	);

/** Why a download failed, as the end of "{title} didn't download — …". */
const why = (e: unknown): string => {
	if (e instanceof FolderUnreachable) {
		return e.reason === "signed_out"
			? "nobody is signed in on the host to reach the download folder"
			: "the download folder's share didn't answer";
	}
	const of = (x: unknown) => (x as { code?: unknown } | null)?.code;
	const code = of(e) ?? of((e as { cause?: unknown } | null)?.cause);
	if (code === "ENOSPC") return "the download folder's disk is full";
	if (
		code === "EACCES" ||
		code === "EPERM" ||
		code === "EROFS" ||
		(e as { _tag?: unknown } | null)?._tag === "FolderDenied"
	) {
		return "ROM Manager can't write to the download folder";
	}
	return e instanceof Error ? e.message : String(e);
};

/** Remove a title's own folder, only when it lies under the download folder. */
const removeTitle = (layout: Layout, root: string, folder: FolderFs) => {
	const rel = path.relative(root, layout.dir);
	if (!rel || rel.startsWith("..") || path.isAbsolute(rel)) {
		return Effect.die(new Error(`${layout.dir} is not inside ${root}`));
	}
	return folder.rm(layout.dir);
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
	const refused = (e: unknown) => new InstallRefused({ message: why(e) });

	/** The title behind an ask, its record, where its files go and the way there. */
	const target = (ask: InstallAsk) =>
		Effect.gen(function* () {
			const t = yield* resolveRomm(ask.externalId, deps).pipe(
				Effect.mapError(refused),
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
			const folder = (deps.folderOf ?? (() => localFolder()))(t.r.root);
			return { ...t, rom, layout, folder, id: ask.externalId };
		});

	/** The title's files as they are now. */
	const sizesOf = (t: { folder: FolderFs; layout: Layout }) =>
		sizesIn(t.folder, [t.layout.dir]);

	/** A download folder that refused a step, as the sentence the player reads. */
	const folderRefusal = (root: string) => (e: FolderError) =>
		e._tag !== "FolderUnreachable"
			? Effect.fail(refused(e))
			: refuse(
					e.reason === "signed_out"
						? `ROM Manager can't reach ${root} — nobody is signed in on the host. Sign in there, then try again.`
						: `ROM Manager can't reach ${root} — the share didn't answer. Check the server, then try again.`,
				);

	const hooks = (
		id: string,
		layout: Layout,
		root: string,
		folder: FolderFs,
	): DownloadHooks => ({
		progress: (job) => deps.reporter.set(rowOf(id, job, "downloading")),
		end: async (job, error) => {
			if (job.stop === "pause") {
				deps.reporter.set(rowOf(id, job, "paused"));
			} else if (job.stop === "cancel") {
				await Effect.runPromise(removeTitle(layout, root, folder));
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
				const sizes = yield* sizesOf(t).pipe(
					Effect.catch(folderRefusal(t.r.root)),
				);
				if (isComplete(t.layout, sizes)) {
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
				const made = yield* t.folder.mkdir(t.layout.dir).pipe(Effect.result);
				if (made._tag === "Failure") {
					if (made.failure._tag === "FolderUnreachable") {
						return yield* folderRefusal(t.r.root)(made.failure);
					}
					if (deps.requestWrite) yield* deps.requestWrite(t.r.root);
					return yield* refuse(
						`Allow ROM Manager to write to ${t.r.root} in the console (Library → Sources), then try again.`,
					);
				}
				const need = remaining(t.layout, sizes);
				const free = yield* t.folder
					.free(t.r.root)
					.pipe(Effect.orElseSucceed(() => undefined));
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
					hooks(t.id, t.layout, t.r.root, t.folder),
					t.folder,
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
				const sizes = yield* sizesOf(t).pipe(
					Effect.orElseSucceed(() => noSizes),
				);
				deps.reporter.set({
					externalId: t.id,
					state: "paused",
					doneBytes: Math.max(0, total - remaining(t.layout, sizes)),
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
				yield* removeTitle(t.layout, t.r.root, t.folder).pipe(
					Effect.catch(folderRefusal(t.r.root)),
				);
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
				const here = yield* t.folder
					.stat(t.layout.dir)
					.pipe(Effect.catch(folderRefusal(t.r.root)));
				if (!here) {
					return yield* refuse(`${title(t.rom)} isn't downloaded.`);
				}
				yield* removeTitle(t.layout, t.r.root, t.folder).pipe(
					Effect.catch(folderRefusal(t.r.root)),
				);
				yield* Effect.logInfo(`romm: removed ${title(t.rom)}`);
				deps.resync();
			}),
	};
};
