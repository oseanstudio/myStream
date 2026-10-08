// The config draft: a local raw-config working copy seeded from GET /api/config.
// Edits patch the RAW (authored) shape — defaults are never baked in; `resolved`
// decodes the draft through the SHARED PlayniteConfigSchema so controls can display
// effective values (e.g. pollMinutes 5 when the file omits it).

import { useAtomSet, useAtomValue } from "@effect/atom-react";
import {
	type Config,
	type RawConfig,
	resolveConfig,
	withoutBlankEntries,
} from "@playnite/contract";
import { toast } from "@unom/ui/toast";
import { Cause, Exit } from "effect";
import { AsyncResult } from "effect/unstable/reactivity";
import { useCallback, useEffect, useMemo, useState } from "react";
import { errorText } from "@/lib/errors";
import { configAtom, SAVE_CONFIG_KEYS, saveConfig } from "./atoms";

export type ConfigDraft = {
	/** False until GET /api/config has succeeded once (render a skeleton). */
	readonly loaded: boolean;
	/** The working copy of the authored (raw) config. `{}` until loaded. */
	readonly draft: RawConfig;
	/** The draft decoded through PlayniteConfigSchema (defaults filled), if valid. */
	readonly resolved: Config | undefined;
	readonly dirty: boolean;
	readonly saving: boolean;
	readonly patch: (patch: Partial<RawConfig>) => void;
	readonly save: () => void;
	readonly discard: () => void;
};

type DraftState = {
	readonly baseline: RawConfig;
	readonly draft: RawConfig;
};

export const useConfigDraft = (): ConfigDraft => {
	const result = useAtomValue(configAtom);
	const saveResult = useAtomValue(saveConfig);
	const write = useAtomSet(saveConfig, { mode: "promiseExit" });
	const [state, setState] = useState<DraftState | null>(null);

	// Seed once from the first successful load; later refetches (our own saves) must not
	// clobber in-progress edits.
	useEffect(() => {
		if (state === null && AsyncResult.isSuccess(result)) {
			const raw = result.value.raw as RawConfig;
			setState({ baseline: raw, draft: raw });
		}
	}, [result, state]);

	const draft = state?.draft ?? {};
	const dirty =
		state !== null &&
		JSON.stringify(state.draft) !== JSON.stringify(state.baseline);

	const resolved = useMemo(() => {
		try {
			return resolveConfig(draft);
		} catch {
			return undefined;
		}
	}, [draft]);

	const patch = useCallback((p: Partial<RawConfig>) => {
		setState((s) => (s === null ? s : { ...s, draft: { ...s.draft, ...p } }));
	}, []);

	const discard = useCallback(() => {
		setState((s) => (s === null ? s : { ...s, draft: s.baseline }));
	}, []);

	const save = useCallback(() => {
		if (state === null) return;
		// A source row the operator added but never typed into is not a filter: `""` is the source
		// key of every game with no Playnite source, so saving one drops all of them. Dropped here,
		// at the save, and the baseline is reset to what was actually written — so the blank row
		// disappears with the save instead of reappearing as unsaved state.
		const raw = withoutBlankEntries(state.draft);
		void write({ payload: raw, reactivityKeys: [...SAVE_CONFIG_KEYS] }).then(
			(exit) => {
				if (Exit.isSuccess(exit)) {
					setState({ baseline: raw, draft: raw });
					toast.success("Configuration saved");
				} else {
					toast.error("Save failed", {
						description: errorText(Cause.squash(exit.cause)),
					});
				}
			},
		);
	}, [state, write]);

	return {
		loaded: state !== null,
		draft,
		resolved,
		dirty,
		saving: AsyncResult.isWaiting(saveResult),
		patch,
		save,
		discard,
	};
};
