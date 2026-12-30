// Every atom the pages read, and the actions they take. Each query carries the `live` key: a
// finished sync, a new activity line or any action refreshes what is on screen.

import { useAtomSet } from "@effect/atom-react";
import { sseAtom } from "@punktfunk/plugin-kit/react";
import {
	ACTIVITY_EVENT,
	ACTIVITY_PATH,
	ActivityLine,
	EngineStatus,
	EVENTS_EVENT,
	EVENTS_PATH,
} from "@rom-manager/contract";
import { toast } from "@unom/ui/toast";
import { Cause, Exit } from "effect";
import { AsyncResult, Atom, Reactivity } from "effect/reactivity";
import { useCallback } from "react";
import { errorText } from "@/lib/errors";
import { apiModeAtom } from "@/mocks/scenario";
import { Api, prefix } from "./client";

export const LIVE = ["live"] as const;

// ── Queries ──

export const homeAtom = Api.query("home", "get", { reactivityKeys: LIVE });
export const activityAtom = Api.query("home", "activity", {
	query: {},
	reactivityKeys: LIVE,
});
export const systemsAtom = Api.query("systems", "list", {
	reactivityKeys: LIVE,
});
export const platformsAtom = Api.query("systems", "platforms", {
	timeToLive: "5 minutes",
});
export const sourcesAtom = Api.query("sources", "list", {
	reactivityKeys: LIVE,
});
export const collectionsAtom = Atom.family((id: string) =>
	Api.query("sources", "collections", {
		params: { id },
		reactivityKeys: LIVE,
	}),
);
export const settingsAtom = Api.query("settings", "get", {
	reactivityKeys: LIVE,
});

export interface GamesFilter {
	readonly q?: string;
	readonly system?: string;
	readonly source?: string;
	readonly state?: string;
	readonly limit: number;
}

/** One query per filter; the key is the filter as JSON so equal filters share an atom. */
export const gamesAtom = Atom.family((key: string) => {
	const f = JSON.parse(key) as GamesFilter;
	return Api.query("games", "list", {
		query: {
			...(f.q ? { q: f.q } : {}),
			...(f.system ? { system: f.system } : {}),
			...(f.source ? { source: f.source } : {}),
			...(f.state ? { state: f.state } : {}),
			limit: String(f.limit),
		},
		reactivityKeys: LIVE,
	});
});

export const gameAtom = Atom.family((id: string) =>
	Api.query("games", "get", { params: { id }, reactivityKeys: LIVE }),
);

// ── Actions ──

export const runSync = Api.mutation("home", "sync");
export const patchGame = Api.mutation("games", "patch");
export const resolveConflict = Api.mutation("games", "resolve");
export const patchSystem = Api.mutation("systems", "patch");
export const askInstall = Api.mutation("systems", "install");
export const addSource = Api.mutation("sources", "add");
export const patchSource = Api.mutation("sources", "patch");
export const removeSource = Api.mutation("sources", "remove");
export const testSource = Api.mutation("sources", "test");
export const signIn = Api.mutation("sources", "signIn");
export const signInAccount = Api.mutation("sources", "accountSignIn");
export const signOutAccount = Api.mutation("sources", "accountSignOut");
export const patchSettings = Api.mutation("settings", "patch");

/**
 * An action that refreshes the page when it lands and says what did not happen when it fails.
 * Resolves to the answer, or `undefined` after a failure.
 */
export const useAction = <Arg extends object, A, E>(
	fn: Atom.AtomResultFn<Arg & { readonly reactivityKeys?: unknown }, A, E>,
	failure: string,
) => {
	const run = useAtomSet(fn, { mode: "promiseExit" });
	return useCallback(
		async (arg: Arg): Promise<A | undefined> => {
			const exit = await run({ ...arg, reactivityKeys: LIVE });
			if (Exit.isSuccess(exit)) return exit.value;
			toast.error(failure, {
				description: errorText(Cause.squash(exit.cause)),
			});
			return undefined;
		},
		[run, failure],
	);
};

// ── Live feeds ──

const statusFeed = sseAtom({
	url: `${prefix}${EVENTS_PATH}`,
	event: EVENTS_EVENT,
	schema: EngineStatus,
});
const activityFeed = sseAtom({
	url: `${prefix}${ACTIVITY_PATH}`,
	event: ACTIVITY_EVENT,
	schema: ActivityLine,
});

const invalidate = Api.runtime.fn((_: undefined) =>
	Reactivity.invalidate(LIVE),
);

/** Mounted by the shell: refreshes the `live` queries when a sync ends or an activity line lands. */
export const liveAtom = Atom.make((get) => {
	if (get(apiModeAtom) === "mock") return null;
	let syncing: boolean | undefined;
	get.subscribe(statusFeed, (s) => {
		if (s === undefined) return;
		if (syncing === true && !s.syncing) get.set(invalidate, undefined);
		syncing = s.syncing;
	});
	get.subscribe(activityFeed, (line) => {
		if (line !== undefined) get.set(invalidate, undefined);
	});
	return null;
});

/** Whether a sync runs: the live feed once it speaks, Home's answer before. */
export const syncingAtom = Atom.make((get) => {
	if (get(apiModeAtom) === "live") {
		const frame = get(statusFeed);
		if (frame !== undefined) return frame.syncing;
	}
	const home = get(homeAtom);
	return AsyncResult.isSuccess(home) && home.value.syncing;
});
