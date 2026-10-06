// Add or edit a custom emulator — the config always supported `emulators[]` (merged over the
// built-ins by id), but there was no way to author one short of hand-editing config.json.
//
// The two fields that decide whether it works at all are the detection paths and the template, so
// both are surfaced with the placeholder rules spelled out rather than left to be discovered.

import { useAtomSet, useAtomValue } from "@effect/atom-react";
import type { EmulatorDef, RawConfig } from "@rom-manager/contract";
import { Button } from "@unom/ui/button";
import { InputText } from "@unom/ui/form/input-text";
import { Switch } from "@unom/ui/form/switch";
import { Spinner } from "@unom/ui/spinner";
import { toast } from "@unom/ui/toast";
import { Cause, Exit } from "effect";
import { AsyncResult } from "effect/unstable/reactivity";
import { useState } from "react";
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

/** `a, b , c` → `["a","b","c"]` — the authored form for the per-OS detection lists. */
const splitList = (s: string): string[] =>
	s
		.split(",")
		.map((v) => v.trim())
		.filter(Boolean);

const joinList = (v: ReadonlyArray<string> | undefined): string =>
	(v ?? []).join(", ");

const Field = ({
	label,
	hint,
	children,
}: {
	label: string;
	hint?: string;
	children: React.ReactNode;
}) => (
	<div className="space-y-1.5">
		<span className="text-sm font-medium">{label}</span>
		{children}
		{hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
	</div>
);

export interface EmulatorEditorProps {
	/** The definition being edited, or undefined to add a new one. */
	existing: EmulatorDef | undefined;
	open: boolean;
	onOpenChange: (open: boolean) => void;
}

export const EmulatorEditor = ({
	existing,
	open,
	onOpenChange,
}: EmulatorEditorProps) => {
	const config = useAtomValue(configAtom);
	const write = useAtomSet(saveConfig, { mode: "promiseExit" });
	const [saving, setSaving] = useState(false);

	const [id, setId] = useState(existing?.id ?? "");
	const [name, setName] = useState(existing?.name ?? "");
	const [template, setTemplate] = useState(existing?.template ?? "{exe} {rom}");
	const [linux, setLinux] = useState(joinList(existing?.detect.linux));
	const [windows, setWindows] = useState(joinList(existing?.detect.windows));
	const [archives, setArchives] = useState(existing?.supportsArchives ?? false);

	const idValid = /^[a-z0-9][a-z0-9-]*$/.test(id);
	const canSave =
		idValid && name.trim().length > 0 && template.trim().length > 0;

	const onSave = async () => {
		if (!AsyncResult.isSuccess(config) || !canSave) return;
		setSaving(true);
		const raw = config.value.raw as RawConfig;
		const def: EmulatorDef = {
			id,
			name: name.trim(),
			detect: { linux: splitList(linux), windows: splitList(windows) },
			template: template.trim(),
			supportsArchives: archives,
		};
		// Replace by id, so editing a custom emulator does not append a duplicate — and so an
		// operator can deliberately shadow a BUILT-IN by reusing its id, which is exactly how the
		// merge in `resolveEmulators` is meant to be used.
		const rest = (raw.emulators ?? []).filter((e) => e.id !== def.id);
		const exit = await write({
			payload: { ...raw, emulators: [...rest, def] },
			reactivityKeys: [...SAVE_CONFIG_KEYS, "emulators"],
		});
		setSaving(false);
		if (Exit.isSuccess(exit)) {
			toast.success(`Saved “${def.name}”`, {
				description: "Re-detect to pick it up.",
			});
			onOpenChange(false);
		} else {
			toast.error("Couldn't save the emulator", {
				description: errorText(Cause.squash(exit.cause)),
			});
		}
	};

	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent className="max-w-lg">
				<DialogHeader>
					<DialogTitle>
						{existing ? `Edit ${existing.name}` : "Add a custom emulator"}
					</DialogTitle>
					<DialogDescription>
						Reusing a built-in id replaces its name and command on this host.
						The paths below are tried first; the built-in's own paths still
						follow.
					</DialogDescription>
				</DialogHeader>

				{/* No max-height here: the dialog surface itself is the scroll container
				    (max-h-[calc(100dvh-2rem)] overflow-y-auto). A second, tighter cap nested
				    inside it just hides the last field — the archives switch — behind an
				    inner scrollbar nobody looks for. */}
				<div className="space-y-4">
					<Field label="Id" hint="Lower-case letters, digits and dashes.">
						<InputText
							value={id}
							disabled={existing !== undefined}
							onChange={(e) => setId(e.target.value)}
							placeholder="mednafen"
							aria-label="Emulator id"
						/>
					</Field>
					<Field label="Name">
						<InputText
							value={name}
							onChange={(e) => setName(e.target.value)}
							placeholder="Mednafen"
							aria-label="Emulator name"
						/>
					</Field>
					<Field
						label="Launch template"
						hint="{exe} is the detected binary, {rom} the game, {core} a libretro core. {rom} and {core} are quoted for you; omit {exe} if the command names its own launcher."
					>
						<InputText
							value={template}
							onChange={(e) => setTemplate(e.target.value)}
							placeholder="{exe} -f {rom}"
							aria-label="Launch template"
						/>
					</Field>
					<Field
						label="Detect on Linux"
						hint="Comma-separated: a PATH name, an absolute path (a portable copy), or flatpak:<app-id>."
					>
						<InputText
							value={linux}
							onChange={(e) => setLinux(e.target.value)}
							placeholder="mednafen, flatpak:com.github.mednafen"
							aria-label="Linux detection"
						/>
					</Field>
					<Field
						label="Detect on Windows"
						hint="Comma-separated absolute paths; %VARS% are expanded."
					>
						<InputText
							value={windows}
							onChange={(e) => setWindows(e.target.value)}
							placeholder="%LOCALAPPDATA%\\Mednafen\\mednafen.exe"
							aria-label="Windows detection"
						/>
					</Field>
					<div className="flex items-center justify-between gap-3">
						<div>
							<span className="text-sm font-medium">Reads archives</span>
							<p className="text-xs text-muted-foreground">
								Whether it can open a .zip/.7z directly. Off means archived ROMs
								are skipped with a reason.
							</p>
						</div>
						<Switch
							checked={archives}
							onCheckedChange={setArchives}
							aria-label="Supports archives"
						/>
					</div>
				</div>

				<DialogFooter>
					<Button
						variant="ghost"
						onClick={() => onOpenChange(false)}
						disabled={saving}
					>
						Cancel
					</Button>
					<Button onClick={() => void onSave()} disabled={!canSave || saving}>
						{saving ? <Spinner className="size-4" /> : null}
						Save
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
};
