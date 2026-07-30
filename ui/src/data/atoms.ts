// Every atom the pages subscribe to. Queries invalidate via reactivity keys; the mutation
// constants document which keys each mutation must pass at call time (AtomHttpApi
// invalidation is per-call: `set({ ..., reactivityKeys: [...KEYS] })`).
import { sseAtom } from "@punktfunk/plugin-kit/react";
import { EVENTS_EVENT, EVENTS_PATH, PluginStatus } from "@virtualhere/contract";
import type { Atom } from "effect/unstable/reactivity";
import { Api, prefix } from "./client";

// ── Queries ────────────────────────────────────────────────────────────────────

export const statusAtom = Api.query("status", "get", {
	reactivityKeys: ["status"],
});

export const configAtom = Api.query("config", "get", {
	reactivityKeys: ["config"],
});

export const devicesAtom = Api.query("devices", "list", {
	reactivityKeys: ["devices"],
});

export const diagnosticsAtom = Api.query("devices", "diagnostics", {
	reactivityKeys: ["diagnostics"],
});

// ── Mutations + the keys they invalidate ───────────────────────────────────────

export const saveConfig = Api.mutation("config", "put");
/** Rules drive binding and every diagnostic, so a save invalidates all of it. */
export const SAVE_CONFIG_KEYS = ["config", "status", "diagnostics"] as const;

export const bindRule = Api.mutation("binding", "bind");
export const releaseBinding = Api.mutation("binding", "release");
/** A manual bind/release changes what is held and what the devices list says. */
export const BINDING_KEYS = ["status", "devices", "diagnostics"] as const;

// ── Live status ────────────────────────────────────────────────────────────────

/**
 * The SSE feed. The binder pushes a frame on every real transition, so a bind shows up
 * the instant it happens rather than on the next poll. `undefined` until the first frame.
 */
export const statusStreamAtom: Atom.Atom<PluginStatus | undefined> = sseAtom({
	url: `${prefix}${EVENTS_PATH}`,
	event: EVENTS_EVENT,
	schema: PluginStatus,
});
