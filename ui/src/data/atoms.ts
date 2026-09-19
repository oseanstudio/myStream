// Every atom the pages subscribe to. Queries invalidate via reactivity keys; the
// mutation constants below document which keys each mutation must pass at call time
// (AtomHttpApi invalidation is per-call: `set({ ..., reactivityKeys: [...KEYS] })`).

import { sseAtom } from "@punktfunk/plugin-kit/react";
import { EngineStatus, EVENTS_EVENT, EVENTS_PATH } from "@rom-manager/contract";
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

export const platformsAtom = Api.query("catalog", "platforms", {
	reactivityKeys: ["catalog"],
	timeToLive: "5 minutes",
});

export const emulatorsAtom = Api.query("catalog", "emulators", {
	reactivityKeys: ["emulators"],
});

// ── Mutations + the keys they invalidate ───────────────────────────────────────

export const saveConfig = Api.mutation("config", "put");
/** A config save changes the desired state everywhere derived from it. */
export const SAVE_CONFIG_KEYS = ["config", "preview", "status"] as const;

export const runSync = Api.mutation("sync", "run");
export const RUN_SYNC_KEYS = ["status", "preview"] as const;

export const runDetect = Api.mutation("catalog", "detect");
export const RUN_DETECT_KEYS = ["emulators", "status"] as const;

/** Folder requests do not mutate this plugin's views; the host stores the decision. */
export const requestAccess = Api.mutation("access", "request");

/**
 * Cover search — a pure read, so it invalidates nothing. The *pick* is an ordinary config save, and
 * `SAVE_CONFIG_KEYS` already refreshes the preview the new cover shows up in.
 */
export const searchArt = Api.mutation("art", "search");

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
 * What pages actually render: the freshest engine status — the latest SSE frame once
 * one has arrived, the plain GET /api/status result before that (and as error/skeleton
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
 * count), report warnings, detection runs.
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
					const n = frame.rootsConfigured;
					push(`Engine connected — ${n} ROM ${n === 1 ? "source" : "sources"}`);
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
							if (report.overWarn) {
								push(
									`Library is over the warning threshold (${report.included} entries)`,
									"warn",
								);
							}
						}
					}
					if (
						frame.detectedAt !== null &&
						frame.detectedAt !== prev.detectedAt
					) {
						push("Emulator detection finished");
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
