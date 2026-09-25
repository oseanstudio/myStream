// The per-game override editor: correct the title a ROM is published under. Covers and details
// come from the host's Art & Metadata sources and are chosen on the game's page in the console.

import { useAtomSet, useAtomValue } from "@effect/atom-react";
import type { GameOverride, RawConfig } from "@rom-manager/contract";
import { Button } from "@unom/ui/button";
import { InputText } from "@unom/ui/form/input-text";
import { Spinner } from "@unom/ui/spinner";
import { toast } from "@unom/ui/toast";
import { Cause, Exit } from "effect";
import { AsyncResult } from "effect/unstable/reactivity";
import { useCallback, useState } from "react";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import { configAtom, SAVE_CONFIG_KEYS, saveConfig } from "@/data/atoms";
import { errorText } from "@/lib/errors";

/** The override fields this dialog edits. `null` clears a field. */
export interface OverridePatch {
	title?: string | null;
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
	const [titleDraft, setTitleDraft] = useState(override?.title ?? "");
	const [saving, setSaving] = useState(false);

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
						Correct the name this title is published under. Covers come from Art
						&amp; Metadata sources: choose one on the game's page in the
						punktfunk console.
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
				</div>

				<DialogFooter>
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
