// Every atom the pages subscribe to. Queries invalidate via reactivity keys; the
// mutation constants below document which keys each mutation must pass at call time
// (AtomHttpApi invalidation is per-call: `set({ ..., reactivityKeys: [...KEYS] })`).

import { EngineStatus, EVENTS_EVENT, EVENTS_PATH } from "@playnite/contract";
import { sseAtom } from "@punktfunk/plugin-kit/react";
import { AsyncResult, Atom } from "effect/unstable/reactivity";
import { installedMockStatusStream } from "@/mocks/register";
import { apiModeAtom } from "@/mocks/scenario";
import { Api, prefix } from "./client";

// ── Queries ────────────────────────────────────────────────────────────────────

export const statusAtom = Api.query("status", "get", {
	reactivityKeys: ["status"],
});

export const configAtom = Api.query("config", "get", {
	reactivityKeys: ["config"],
});

export const previewAtom = Api.query("library", "preview", {
	reactivityKeys: ["preview"],
});

// ── Mutations + the keys they invalidate ───────────────────────────────────────

export const saveConfig = Api.mutation("config", "put");
/** A config save changes the desired state everywhere derived from it. */
export const SAVE_CONFIG_KEYS = ["config", "preview", "status"] as const;

export const runSync = Api.mutation("sync", "run");
export const RUN_SYNC_KEYS = ["status", "preview"] as const;

// ── Live status (SSE with polling fallback) ────────────────────────────────────

/** The real SSE feed. Only mounted in live mode (the mock branch never `get`s it). */
const liveStatusStream = sseAtom({
	url: `${prefix}${EVENTS_PATH}`,
	event: EVENTS_EVENT,
	schema: EngineStatus,
});

/**
 * The status frame stream, mode-independent: SSE in live mode, the fixture ticker in
 * mock mode. `undefined` until the first frame arrives.
 */
export const statusStreamAtom: Atom.Atom<EngineStatus | undefined> = Atom.make(
	(get) => {
		if (get(apiModeAtom) === "mock") {
			const mock = installedMockStatusStream();
			return mock === undefined ? undefined : get(mock);
		}
		return get(liveStatusStream);
	},
);

/**
 * What pages actually render: the freshest engine status — the latest SSE frame once one
 * has arrived, the plain GET /api/status result before that (and as error/skeleton
 * source, since the SSE stream never fails).
 */
export const liveStatusAtom: Atom.Atom<Atom.Type<typeof statusAtom>> =
	Atom.make((get) => {
		const frame = get(statusStreamAtom);
		if (frame !== undefined) {
			return AsyncResult.success<EngineStatus, Atom.Failure<typeof statusAtom>>(
				frame,
			);
		}
		return get(statusAtom);
	});

// ── Status transitions → activity feed ─────────────────────────────────────────

export type StatusEvent = {
	readonly id: string;
	readonly at: number;
	readonly text: string;
	readonly level: "info" | "warn" | "error";
};

const EVENT_LIMIT = 50;

/**
 * Folds the status frame stream into a bounded activity list for the Overview feed —
 * client-side only, no history endpoint: connect, sync start/finish (with the report's
 * count), report warnings, export read errors, and a fresh export appearing.
 */
export const statusEventsAtom: Atom.Atom<ReadonlyArray<StatusEvent>> =
	Atom.make((get) => {
		let prev: EngineStatus | undefined;
		let items: ReadonlyArray<StatusEvent> = [];
		let seq = 0;
		get.subscribe(
			statusStreamAtom,
			(frame) => {
				if (frame === undefined) return;
				const next: Array<StatusEvent> = [];
				const push = (text: string, level: StatusEvent["level"] = "info") =>
					next.push({ id: `ev-${seq++}`, at: Date.now(), text, level });

				if (prev === undefined) {
					push(
						frame.location.file === null
							? "Engine connected — waiting for the Playnite exporter"
							: `Engine connected — reading ${frame.location.viaIngest ? "the ingest inbox" : "Playnite's ExtensionsData"}`,
					);
					if (frame.exportError !== null) push(frame.exportError, "error");
					if (frame.syncing) push("Sync running");
				} else {
					if (!prev.syncing && frame.syncing) push("Sync started");
					if (prev.syncing && !frame.syncing) {
						const report = frame.lastReport;
						if (report === null) {
							push("Sync finished");
						} else {
							push(
								`Reconciled ${report.included} ${report.included === 1 ? "title" : "titles"}`,
							);
							for (const warning of report.warnings) push(warning, "warn");
						}
					}
					if (
						frame.exportError !== null &&
						frame.exportError !== prev.exportError
					) {
						push(frame.exportError, "error");
					}
					if (prev.exportError !== null && frame.exportError === null) {
						push("Exporter output is readable again");
					}
					if (
						frame.location.mtime !== null &&
						frame.location.mtime !== prev.location.mtime
					) {
						push("Playnite wrote a new library export");
					}
				}

				prev = frame;
				if (next.length > 0) {
					items = [...items, ...next].slice(-EVENT_LIMIT);
					get.setSelf(items);
				}
			},
			{ immediate: true },
		);
		return items;
	});
