// Reading the exporter's RUNNING document, and deciding what to tell the host.
//
// Pure of Effect (plain sync fs + pure decisions) so it unit-tests against tmp dirs and a
// fixed clock; the engine service wraps it in a loop. The library reader next door
// (`locate.ts`) already resolved WHICH directory the exporter is dropping into — the
// running file lives beside the library one, in whichever of the two drop points won, so
// this takes that directory rather than repeating the search.

import * as fs from "node:fs";
import * as path from "node:path";
import {
	RUNNING_FILE,
	RUNNING_MAX_AGE_MS,
	RunningExport,
	type RunningTitle,
} from "@playnite/contract";
import { Schema } from "effect";

const decodeRunning = Schema.decodeUnknownSync(RunningExport);

/** What the exporter is currently claiming, and whether it is worth believing. */
export interface RunningRead {
	/** The titles to report, or `[]`. Empty is a REPORT ("nothing is running"), not silence. */
	readonly titles: ReadonlyArray<RunningTitle>;
	/**
	 * Whether we have anything to say at all.
	 *
	 * `false` means **stay quiet** — no document, an unreadable or too-new one, or one too old to
	 * stand behind. That is not the same as reporting an empty set: silence lets the host's own
	 * claim expire and hand tracking back to its process scan, where an empty report would assert
	 * that every game had stopped and end a live streaming session.
	 */
	readonly usable: boolean;
	/** Why we are staying quiet, for the status surface. `null` when `usable`. */
	readonly reason: string | null;
	/** Age of the document in ms, when one was read. */
	readonly ageMs: number | null;
}

const quiet = (reason: string, ageMs: number | null = null): RunningRead => ({
	titles: [],
	usable: false,
	reason,
	ageMs,
});

/**
 * Read `punktfunk-running.json` from the exporter's drop directory.
 *
 * Every failure is a reason to stay quiet rather than an exception: this runs on a loop, the file
 * is written by another process that may be mid-write, and a missing one is the ordinary state of a
 * box where nobody is playing anything.
 */
export const readRunning = (dir: string, now: number): RunningRead => {
	const file = path.join(dir, RUNNING_FILE);
	let raw: string;
	try {
		raw = fs.readFileSync(file, "utf8");
	} catch {
		// The exporter deletes this file when Playnite closes, so absence is normal and means
		// exactly what it says: nobody is here to tell us anything.
		return quiet(
			"no running export — Playnite is not running, or its exporter predates 0.4.0",
		);
	}
	let doc: RunningExport;
	try {
		doc = decodeRunning(JSON.parse(raw));
	} catch (e) {
		return quiet(`${RUNNING_FILE} is not usable: ${e}`);
	}

	// The freshness gate. The exporter re-stamps this every 30s while anything is running, purely
	// so that a Playnite which died mid-game stops being believed — see RUNNING_MAX_AGE_MS.
	const stamped = Date.parse(doc.generatedAt);
	const ageMs = Number.isFinite(stamped) ? now - stamped : null;
	if (ageMs === null) {
		return quiet(`${RUNNING_FILE} carries no usable timestamp`);
	}
	// A stamp in the FUTURE is a clock disagreement, not staleness (the exporter runs as the
	// interactive user, this as a service; a DST or NTP step hits one before the other). Treat it
	// as fresh — the alternative is going silent for as long as the skew lasts.
	if (ageMs > RUNNING_MAX_AGE_MS) {
		return quiet(
			`the running export is ${Math.round(ageMs / 1000)}s old — nothing is standing behind it`,
			ageMs,
		);
	}

	return {
		titles: doc.running.map((g) => ({
			external_id: g.id,
			// 0 is the exporter's "no pid" — never send it on as one.
			...(g.pid > 0 ? { pid: g.pid } : {}),
		})),
		usable: true,
		reason: null,
		ageMs,
	};
};

/** Whether two reports say the same thing, so an unchanged one need not be re-sent. */
export const sameTitles = (
	a: ReadonlyArray<RunningTitle>,
	b: ReadonlyArray<RunningTitle>,
): boolean => {
	if (a.length !== b.length) return false;
	const key = (t: RunningTitle) => `${t.external_id}:${t.pid ?? 0}`;
	const as = a.map(key).sort();
	const bs = b.map(key).sort();
	return as.every((v, i) => v === bs[i]);
};
