// The only writer of RTSS's profile and of the journal. The promise: the operator's own limit
// always comes back — journal before cap, restore on stream end, restore on start, restore on
// clean shutdown.
import * as fs from "node:fs";
import * as path from "node:path";
import {
	atomicWriteFile,
	ensureStateDir,
	PluginInfo,
	statePath,
} from "@punktfunk/plugin-kit";
import { Context, Data, Effect, Layer, Ref } from "effect";
import { grantCommand } from "./checks.js";
import { RtssConfig } from "./config.js";
import {
	describe,
	type Framerate,
	readFramerate,
	writeFramerate,
} from "./profile.js";

export class RtssError extends Data.TaggedError("RtssError")<{
	readonly detail: string;
	readonly cause?: unknown;
}> {
	override get message(): string {
		return this.detail;
	}
}

/** `restore.json`: the profile we changed and what it said before. */
export interface Restore extends Framerate {
	readonly profile: string;
}

export const JOURNAL_FILE = "restore.json";
export const globalProfile = (installDir: string): string =>
	path.join(installDir, "Profiles", "Global");
/** A fresh RTSS has no `Profiles\Global`; it copies this on the first edit, and so do we. */
export const globalTemplate = (installDir: string): string =>
	path.join(installDir, "ProfileTemplates", "Global");

export interface LimiterService {
	/** Cap for one stream. The first cap journals the operator's limit; later ones overwrite the cap. */
	readonly apply: (
		key: string,
		fr: Framerate,
	) => Effect.Effect<string, RtssError>;
	/** Drop one stream's cap. The last one out puts the journaled limit back. */
	readonly release: (key: string) => Effect.Effect<string, RtssError>;
	/** Put the journaled limit back regardless of streams — startup, shutdown, a dropped backlog. */
	readonly restoreAll: Effect.Effect<Restore | undefined, RtssError>;
	readonly current: Effect.Effect<Framerate, RtssError>;
	readonly pending: Effect.Effect<Restore | undefined>;
	readonly profile: Effect.Effect<string, RtssError>;
}

export class RtssLimiter extends Context.Service<RtssLimiter, LimiterService>()(
	"rtss/Limiter",
) {
	static readonly layer: Layer.Layer<
		RtssLimiter,
		never,
		RtssConfig | PluginInfo
	> = Layer.effect(RtssLimiter)(
		Effect.gen(function* () {
			const config = yield* RtssConfig;
			const { name } = yield* PluginInfo;
			const journal = statePath(name, JOURNAL_FILE);
			// Live caps in arrival order; memory only — the journal is what survives a crash.
			const active = yield* Ref.make(new Map<string, Framerate>());

			const installDir = config.load.pipe(
				Effect.map((c) => c.installDir),
				Effect.mapError(
					(e) => new RtssError({ detail: `config: ${e.message}` }),
				),
			);
			const profile = installDir.pipe(Effect.map(globalProfile));
			const readText = (file: string) =>
				Effect.try({
					try: () => fs.readFileSync(file, "latin1"),
					catch: (cause) =>
						new RtssError({
							detail: `can't read ${file} → ${grantCommand(path.dirname(file))}`,
							cause,
						}),
				});
			// In place, not temp+rename: modify on the one file is the least the runner's account needs.
			const writeText = (file: string, text: string) =>
				Effect.try({
					try: () => fs.writeFileSync(file, text, "latin1"),
					catch: (cause) =>
						new RtssError({
							detail: `can't write ${file} → ${grantCommand(path.dirname(file))}`,
							cause,
						}),
				});
			// Missing profile: seed it from the template (or empty) — exactly what RTSS does on its
			// first edit, so the hook and the GUI see a file that reads like one RTSS wrote.
			const seed = (file: string, template: string) =>
				Effect.try({
					try: () => {
						let text = "";
						try {
							text = fs.readFileSync(template, "latin1");
						} catch {}
						fs.writeFileSync(file, text, { encoding: "latin1", flag: "wx" });
						return text;
					},
					catch: (cause) =>
						new RtssError({
							detail: `can't create ${file} → ${grantCommand(path.dirname(file))}`,
							cause,
						}),
				});
			const readOrSeed = (dir: string) =>
				readText(globalProfile(dir)).pipe(
					Effect.catch((e) =>
						(e.cause as NodeJS.ErrnoException | undefined)?.code === "ENOENT"
							? seed(globalProfile(dir), globalTemplate(dir))
							: Effect.fail(e),
					),
				);
			const setLimit = (file: string, fr: Framerate) =>
				readText(file).pipe(
					Effect.flatMap((text) => writeText(file, writeFramerate(text, fr))),
				);

			const pending = Effect.sync((): Restore | undefined => {
				try {
					const r = JSON.parse(fs.readFileSync(journal, "utf8")) as Restore;
					return typeof r.profile === "string" &&
						Number.isFinite(r.limit) &&
						Number.isFinite(r.denominator)
						? r
						: undefined;
				} catch {
					return undefined;
				}
			});
			const remember = (r: Restore) =>
				ensureStateDir(name).pipe(
					Effect.andThen(() =>
						atomicWriteFile(journal, JSON.stringify(r, null, "\t")),
					),
					Effect.mapError(
						(e) =>
							new RtssError({
								detail: `can't write ${journal}`,
								cause: e.cause,
							}),
					),
				);
			const forget = Effect.sync(() => {
				try {
					fs.unlinkSync(journal);
				} catch {}
			});
			// The journal outlives a failed write, so the next restore tries again.
			const restore = (r: Restore) =>
				setLimit(r.profile, r).pipe(Effect.andThen(forget));

			const apply = (key: string, fr: Framerate) =>
				Effect.gen(function* () {
					const dir = yield* installDir;
					const file = globalProfile(dir);
					if ((yield* pending) === undefined) {
						const before = readFramerate(yield* readOrSeed(dir));
						// Journal BEFORE the cap: a crash between the two leaves a restore, never loses one.
						yield* remember({ profile: file, ...before });
					}
					yield* setLimit(file, fr);
					yield* Ref.update(active, (m) => new Map(m).set(key, fr));
					return `${describe(fr)} for ${key}`;
				});

			const restoreAll = Effect.gen(function* () {
				yield* Ref.set(active, new Map());
				const r = yield* pending;
				if (r !== undefined) yield* restore(r);
				return r;
			});

			const release = (key: string) =>
				Effect.gen(function* () {
					const rest = new Map(yield* Ref.get(active));
					if (!rest.delete(key)) return `no cap held for ${key}`;
					yield* Ref.set(active, rest);
					const survivor = [...rest.values()].at(-1);
					if (survivor !== undefined) {
						yield* setLimit(yield* profile, survivor);
						return `${key} ended; ${describe(survivor)} stays for the other stream`;
					}
					const r = yield* restoreAll;
					return r === undefined
						? `${key} ended; nothing to restore`
						: `${key} ended; back to ${describe(r)}`;
				});

			return {
				apply,
				release,
				restoreAll,
				current: profile.pipe(
					Effect.flatMap(readText),
					Effect.map(readFramerate),
				),
				pending,
				profile,
			} satisfies LimiterService;
		}),
	);
}
