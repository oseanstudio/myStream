// Before a title starts, the host makes its emulator ready (`POST /emulators/{id}/prepare`):
// first-run questions answered, and the platform's firmware in place when a RomM server holds
// it. Every ROM Manager launch asks; the host's answer is idempotent, so asking twice is free.
import type { Config } from "@rom-manager/contract";
import { Effect } from "effect";
import { resolvePlatforms } from "../domain/platforms.js";
import { effectiveLaunch } from "../domain/reconcile.js";
import { romIdOf } from "../domain/romm/candidates.js";
import type { CacheLike } from "./romm.js";

/** What preparing did for one copy of the emulator. */
export interface PreparedCopy {
	readonly exe: string;
	readonly steps: ReadonlyArray<{
		readonly kind: string;
		readonly target: string;
		readonly outcome: string;
		readonly note?: string;
	}>;
}

/** The host call. `platform` is an id or alias the host's catalog knows. */
export type PrepareHost = (
	emulator: string,
	body: { platform?: string; firmware_dir?: string },
) => Effect.Effect<ReadonlyArray<PreparedCopy>, unknown>;

/** One line per step that changed something or could not; nothing for what was already so. */
export const logPrepared = (
	emulator: string,
	copies: ReadonlyArray<PreparedCopy>,
): Effect.Effect<void> =>
	Effect.forEach(copies, (copy) =>
		Effect.forEach(copy.steps, (s) => {
			const line = `prepare ${emulator}: ${s.kind} ${s.target}${s.note ? ` — ${s.note}` : ""}`;
			if (s.outcome === "failed") return Effect.logWarning(line);
			if (s.outcome === "applied") return Effect.logInfo(line);
			return Effect.void;
		}),
	).pipe(Effect.asVoid);

/** Asks the host, and logs rather than fails: a launch never waits on its answer. */
export const prepareEmulator = (
	prepare: PrepareHost,
	emulator: string,
	body: { platform?: string; firmware_dir?: string },
): Effect.Effect<void> =>
	prepare(emulator, body).pipe(
		Effect.flatMap((copies) => logPrepared(emulator, copies)),
		Effect.catch((e) =>
			Effect.logWarning(
				`prepare ${emulator}: the host didn't answer — ${String(e)}`,
			),
		),
	);

/**
 * The host's ids (`custom:<id>`) for our local titles that no RomM server lists: those are
 * the ones the RomM hold does not see.
 */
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

/** A local title's launch: its emulator gets the first-run answers, no firmware. */
export const prepareLocal = (
	app: string | null | undefined,
	deps: {
		readonly config: Effect.Effect<Config, unknown>;
		readonly cache: CacheLike;
		readonly prepare: PrepareHost;
	},
): Effect.Effect<void> =>
	Effect.gen(function* () {
		const externalId = app
			? (yield* deps.cache.get).localIds?.[app]
			: undefined;
		if (!externalId) return;
		const config = yield* deps.config;
		const platform = resolvePlatforms(config.platforms).get(
			externalId.split("/")[0] ?? "",
		);
		if (!platform) return;
		const { emulator } = effectiveLaunch(
			platform,
			config,
			config.gameOverrides[externalId],
		);
		yield* prepareEmulator(deps.prepare, emulator, {
			platform: platform.libretroSystem ?? platform.id,
		});
	}).pipe(Effect.catch(() => Effect.void));
