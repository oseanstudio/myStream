// The second half of the CROSS-PROCESS contract: `punktfunk-running.json`, written beside
// the library export by the same C# GenericPlugin. Keep it in lockstep with the
// `RunningGame` / `RunningExport` types in `exporter/Model.cs`.
//
// WHY A SEPARATE DOCUMENT (the reasoning is duplicated in Model.cs on purpose — the two
// halves are edited by different people at different times):
//   - the library export is the whole catalogue, and rewriting it on every game start and
//     stop is absurd at 1000 games;
//   - the plugin fingerprints the library entries to decide whether to reconcile, so
//     folding a fact that changes on every launch into it would turn each launch into a
//     full library PUT;
//   - a NEW FILE needs no `SCHEMA` bump, so an older plugin ignores it rather than
//     refusing the whole sync (see the warning on `SCHEMA` in ./export.ts).
import { Effect, Schema } from "effect";

/** The file the exporter writes beside `punktfunk-library.json`, in both drop points. */
export const RUNNING_FILE = "punktfunk-running.json";

/** Schema version this reader understands (checked `<=`, like the library export). */
export const RUNNING_SCHEMA = 1;

/**
 * How old a running document may be before it stops being believed.
 *
 * The exporter re-stamps it every 30s while anything is running, purely to prove Playnite
 * is still there. Past this, "still running" is a claim nobody is standing behind any more
 * — Playnite was killed, or the box hibernated — and continuing to report it would keep a
 * streaming session open for a game that may have exited unseen. Three missed heartbeats,
 * so an ordinary hiccup never costs a live report.
 *
 * Deliberately shorter than the host's own report TTL: the honest thing is to stop
 * reporting, not to let the host time us out.
 */
export const RUNNING_MAX_AGE_MS = 90_000;

const withDefault = <S extends Schema.Top>(schema: S, value: S["Encoded"]) =>
	schema.pipe(
		Schema.withDecodingDefaultKey(Effect.succeed(value), {
			encodingStrategy: "omit",
		}),
	);

/** One game Playnite reports running. */
export const RunningGame = Schema.Struct({
	/** Playnite's stable game Guid ("d" format) — the same key `ExportedGame.id` uses. */
	id: Schema.String,
	/**
	 * The process Playnite started, or `0` when it has none (the SDK's own caveat: the pid
	 * "might not be valid for all started games depending on how the game was started").
	 * Passed through to the host, which re-resolves and start-time-pins it before ever
	 * signalling it — so a stale number costs nothing and a good one is what lets "End
	 * game" reach a title the host's matcher cannot find.
	 */
	pid: withDefault(Schema.Number, 0),
});
export type RunningGame = typeof RunningGame.Type;

/**
 * One title as the HOST is told about it: `PUT /library/provider/playnite/running`, body
 * `{ running: RunningTitle[] }`, keyed by the same `external_id` the reconcile uses.
 *
 * Declared here rather than imported from the kit so this plugin is not gated on a kit
 * publish; `@punktfunk/plugin-kit`'s `ProviderClient.reportRunning` is the same shape and
 * this moves onto it at the next bump.
 */
export interface RunningTitle {
	readonly external_id: string;
	readonly pid?: number;
}

/** The whole running document. Decoding it IS the schema-version guard. */
export const RunningExport = Schema.Struct({
	schema: Schema.Number.pipe(
		Schema.check(
			Schema.isLessThanOrEqualTo(RUNNING_SCHEMA, {
				description: `a punktfunk-running.json schema this plugin understands (≤ ${RUNNING_SCHEMA}) — a higher one means the Playnite exporter is newer than the plugin; update the plugin`,
			}),
		),
	),
	/** ISO-8601 UTC, re-stamped on every heartbeat — this is the freshness clock. */
	generatedAt: withDefault(Schema.String, ""),
	/** The COMPLETE set of running games. Absent from it means stopped. */
	running: Schema.Array(RunningGame),
});
export type RunningExport = typeof RunningExport.Type;
