// The host provider-reconcile wire shapes (mirrors `@punktfunk/host`'s generated `ProviderEntryInput`
// et al. — the facade doesn't re-export them, and we PUT the raw array via `pf.request`, so we own the
// shape here). Kept minimal and stable; the host validates it.

/** Cover art — all URLs (or `data:` URLs). The console/clients prefer `portrait` for a grid. */
export interface Artwork {
	portrait?: string | null;
	hero?: string | null;
	logo?: string | null;
	header?: string | null;
}

/** How the host launches a title. For this plugin always `{ kind: "command", value: <shell command> }`
 *  — the host wraps it as `cmd.exe /c <value>` in the interactive user session (Windows). */
export interface LaunchSpec {
	kind: "command";
	value: string;
}

/** A per-title prep/undo step: `do` runs before launch, `undo` at session end (reverse order). */
export interface PrepCmd {
	do: string;
	undo?: string | null;
}

/** One title in the declarative reconcile payload (`PUT /api/v1/library/provider/playnite`). */
export interface ProviderEntryInput {
	/** The provider's stable id for this title — the reconcile diff key (Playnite's game Guid). */
	external_id: string;
	title: string;
	art?: Artwork;
	launch?: LaunchSpec | null;
	prep?: PrepCmd[];
}
