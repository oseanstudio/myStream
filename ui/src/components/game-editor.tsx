// The per-game override editor: correct a title, and PICK the cover rather than hoping the art
// provider's fuzzy search guessed right.
//
// Wrong covers are a search problem, not a data problem — SteamGridDB's autocomplete confidently
// returns *a* game for almost any term, and the plugin used to take the first hit unseen. So the fix
// is a choice: search, look at the candidates, pin one. The pin is stored as `artGameId` and skips
// searching entirely on every later sync.

import { useAtomSet, useAtomValue } from "@effect/atom-react";
import type {
	ArtCandidate,
	GameOverride,
	RawConfig,
} from "@rom-manager/contract";
import { Button } from "@unom/ui/button";
import { InputText } from "@unom/ui/form/input-text";
import { Spinner } from "@unom/ui/spinner";
import { toast } from "@unom/ui/toast";
import { Cause, Exit } from "effect";
import { AsyncResult } from "effect/unstable/reactivity";
import { Check, Gamepad2, Search } from "lucide-react";
import { useCallback, useState } from "react";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import {
	configAtom,
	SAVE_CONFIG_KEYS,
	saveConfig,
	searchArt,
} from "@/data/atoms";
import { errorText } from "@/lib/errors";

/** The override fields this dialog edits. `null` clears a field. */
export interface OverridePatch {
	title?: string | null;
	artTitle?: string | null;
	artGameId?: string | null;
}

/**
 * Merge a patch into `gameOverrides[externalId]` on the CURRENT raw config and save.
 *
 * Two rules that are easy to get wrong and silently corrupt the file: an `optionalKey` field must be
 * OMITTED rather than set to undefined, and an override that ends up empty must be deleted outright
 * so the file does not accumulate `{}` entries for every game anyone ever opened.
 */
export const useSaveOverride = () => {
	const config = useAtomValue(configAtom);
	const write = useAtomSet(saveConfig, { mode: "promiseExit" });
	return useCallback(
		async (externalId: string, patch: OverridePatch): Promise<boolean> => {
			if (!AsyncResult.isSuccess(config)) return false;
			const raw = config.value.raw as RawConfig;
			const overrides: Record<string, GameOverride> = {
				...(raw.gameOverrides ?? {}),
			};
			const next: Record<string, unknown> = { ...overrides[externalId] };
			for (const [key, value] of Object.entries(patch)) {
				const trimmed = typeof value === "string" ? value.trim() : value;
				if (trimmed === null || trimmed === "" || trimmed === undefined) {
					delete next[key];
				} else {
					next[key] = trimmed;
				}
			}
			if (Object.keys(next).length === 0) delete overrides[externalId];
			else overrides[externalId] = next as GameOverride;

			const exit = await write({
				payload: { ...raw, gameOverrides: overrides },
				reactivityKeys: [...SAVE_CONFIG_KEYS],
			});
			if (!Exit.isSuccess(exit)) {
				toast.error("Couldn't save the change", {
					description: errorText(Cause.squash(exit.cause)),
				});
				return false;
			}
			return true;
		},
		[config, write],
	);
};

export interface GameEditorProps {
	externalId: string;
	/** The title as currently published — the starting point for a correction. */
	title: string;
	override: GameOverride | undefined;
	open: boolean;
	onOpenChange: (open: boolean) => void;
}

export const GameEditor = ({
	externalId,
	title,
	override,
	open,
	onOpenChange,
}: GameEditorProps) => {
	const save = useSaveOverride();
	const searchResult = useAtomValue(searchArt);
	const runSearch = useAtomSet(searchArt, { mode: "promiseExit" });
	const searching = AsyncResult.isWaiting(searchResult);

	const [titleDraft, setTitleDraft] = useState(override?.title ?? "");
	const [term, setTerm] = useState(override?.artTitle ?? title);
	const [candidates, setCandidates] = useState<
		ReadonlyArray<ArtCandidate> | undefined
	>(undefined);
	const [searchable, setSearchable] = useState(true);
	const [saving, setSaving] = useState(false);

	const pinned = override?.artGameId;

	const onSearch = () => {
		void runSearch({ payload: { term } }).then((exit) => {
			if (!Exit.isSuccess(exit)) {
				toast.error("Cover search failed", {
					description: errorText(Cause.squash(exit.cause)),
				});
				return;
			}
			// A provider with no searchable catalogue (libretro-thumbnails) reports `provider: null`
			// — the honest answer is "type the right name", not an empty results list.
			setSearchable(exit.value.provider !== null);
			setCandidates(exit.value.candidates);
		});
	};

	const commit = async (patch: OverridePatch) => {
		setSaving(true);
		const ok = await save(externalId, patch);
		setSaving(false);
		if (ok) onOpenChange(false);
	};

	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent className="max-w-lg">
				<DialogHeader>
					<DialogTitle>Edit “{title}”</DialogTitle>
					<DialogDescription>
						Correct the name this title is published under, and choose which
						game its cover comes from.
					</DialogDescription>
				</DialogHeader>

				<div className="space-y-5">
					<div className="space-y-2">
						<span className="text-sm font-medium">Title</span>
						<InputText
							value={titleDraft}
							placeholder={title}
							onChange={(e) => setTitleDraft(e.target.value)}
							aria-label="Title override"
						/>
						<p className="text-xs text-muted-foreground">
							Leave empty to use the name parsed from the filename.
						</p>
					</div>

					<div className="space-y-2">
						<span className="text-sm font-medium">Cover</span>
						{pinned ? (
							<p className="text-xs text-muted-foreground">
								Currently pinned to <code>{pinned}</code>.
							</p>
						) : null}
						<div className="flex gap-2">
							<InputText
								value={term}
								onChange={(e) => setTerm(e.target.value)}
								placeholder="Search the art provider…"
								aria-label="Cover search term"
								onKeyDown={(e) => {
									if (e.key === "Enter") onSearch();
								}}
							/>
							{/* size="input" exists for exactly this: a button beside a field. The default
							    size is h-9 against the input's h-input-height and reads as misaligned. */}
							<Button
								size="input"
								variant="outline"
								onClick={onSearch}
								disabled={searching || term.trim().length === 0}
							>
								{searching ? (
									<Spinner className="size-4" />
								) : (
									<Search className="size-4" />
								)}
								Search
							</Button>
						</div>

						{!searchable ? (
							<p className="text-xs text-muted-foreground">
								The active art provider has no searchable catalogue. Set a
								SteamGridDB API key in Settings to pick covers, or correct the
								title above — libretro thumbnails are matched by name.
							</p>
						) : null}

						{candidates !== undefined && searchable ? (
							candidates.length === 0 ? (
								<p className="text-xs text-muted-foreground">
									Nothing found for “{term}”.
								</p>
							) : (
								<ul className="max-h-72 space-y-1 overflow-y-auto rounded-card border p-1">
									{candidates.map((c) => (
										<li key={c.id}>
											<button
												type="button"
												disabled={saving}
												onClick={() =>
													void commit({ artGameId: c.id, artTitle: null })
												}
												className="flex w-full items-center gap-3 rounded px-2 py-1.5 text-left text-sm hover:bg-secondary"
											>
												{/* The cover IS the answer to "which of these is my game" — three
												    rows of near-identical words are not distinguishable, three
												    covers are. A candidate whose thumb lookup came back empty keeps
												    the same footprint, so the rows stay aligned either way. */}
												<span className="flex aspect-[2/3] w-10 shrink-0 items-center justify-center overflow-hidden rounded bg-gradient-to-br from-secondary to-muted">
													{c.thumb === null ? (
														<Gamepad2 className="size-4 text-muted-foreground/50" />
													) : (
														<img
															src={c.thumb}
															alt=""
															loading="lazy"
															className="h-full w-full object-cover"
														/>
													)}
												</span>
												<span className="min-w-0 flex-1 truncate">
													{c.name}
												</span>
												{c.id === pinned ? (
													<Check className="size-4 shrink-0 text-accent" />
												) : null}
											</button>
										</li>
									))}
								</ul>
							)
						) : null}
					</div>
				</div>

				<DialogFooter>
					<Button
						variant="ghost"
						disabled={saving || (!pinned && !override?.artTitle)}
						onClick={() => void commit({ artGameId: null, artTitle: null })}
					>
						Reset cover
					</Button>
					<Button
						disabled={saving}
						onClick={() => void commit({ title: titleDraft })}
					>
						{saving ? <Spinner className="size-4" /> : null}
						Save title
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
};
