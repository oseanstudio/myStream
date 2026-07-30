// Rules — the passthrough allowlist, plus the global trigger.
//
// Everything here is operator-authored by design: nothing a streaming client sends can
// influence which device is handed over. Attaching USB to the host is an input-trust
// escalation, so this list is the control.

import { Button } from "@unom/ui/button";
import Card from "@unom/ui/card";
import { EmptyState } from "@unom/ui/empty-state";
import { Skeleton } from "@unom/ui/skeleton";
import type { BindTrigger, RawConfig, VhRule } from "@virtualhere/contract";
import { Plus, Trash2, Waypoints } from "lucide-react";
import { SaveBar } from "@/components/save-bar";
import { useConfigDraft } from "@/data/drafts";
import type { PageProps } from "@/routes";

const TRIGGERS: ReadonlyArray<{
	readonly value: BindTrigger;
	readonly label: string;
	readonly hint: string;
}> = [
	{
		value: "stream",
		label: "While streaming",
		hint: "Handed over when video starts, returned when it stops. The narrowest window, and the only one that can also filter by game.",
	},
	{
		value: "session",
		label: "For the whole session",
		hint: "Held from session start to session end, including menus and pauses.",
	},
	{
		value: "client",
		label: "While the client is connected",
		hint: "Held from connect to disconnect. The widest window — the couch gives up its device for as long as it is connected.",
	},
];

const Field = ({
	label,
	hint,
	value,
	placeholder,
	onChange,
}: {
	label: string;
	hint?: string;
	value: string;
	placeholder?: string;
	onChange: (v: string) => void;
}) => (
	<label className="block space-y-1">
		<span className="font-medium text-sm">{label}</span>
		<input
			className="w-full rounded-md border border-border bg-background px-3 py-1.5 text-sm outline-none focus:border-primary"
			value={value}
			placeholder={placeholder}
			onChange={(e) => onChange(e.target.value)}
		/>
		{hint !== undefined ? (
			<span className="block text-muted-foreground text-xs">{hint}</span>
		) : null}
	</label>
);

export const RulesPage = ({ navigate }: PageProps) => {
	const config = useConfigDraft();
	const rules: readonly VhRule[] =
		(config.draft.rules as readonly VhRule[] | undefined) ?? [];
	const trigger = config.resolved?.bindOn ?? "stream";

	const writeRules = (next: readonly VhRule[]) =>
		config.patch({ rules: next as RawConfig["rules"] });

	const update = (index: number, patch: Partial<VhRule>) =>
		writeRules(
			rules.map((r, i) => (i === index ? ({ ...r, ...patch } as VhRule) : r)),
		);

	const updateMatch = (index: number, key: "name" | "address", v: string) =>
		update(index, {
			// One key at a time: a rule carrying both is legal but confusing, and address
			// silently wins. Clearing the other keeps what the operator sees honest.
			match: v === "" ? {} : { [key]: v },
		} as Partial<VhRule>);

	if (!config.loaded) {
		return (
			<div className="space-y-4">
				<Skeleton className="h-10 w-56" />
				<Skeleton className="h-48" />
			</div>
		);
	}

	return (
		<div className="space-y-6">
			<Card className="space-y-3 p-5">
				<div>
					<h2 className="font-medium">When to hand the device over</h2>
					<p className="text-muted-foreground text-sm">
						Applies to every rule. The couch keeps its device the rest of the
						time.
					</p>
				</div>
				<div className="grid gap-2 sm:grid-cols-3">
					{TRIGGERS.map((t) => (
						<button
							key={t.value}
							type="button"
							onClick={() => config.patch({ bindOn: t.value })}
							className={`rounded-card border p-3 text-left transition ${
								trigger === t.value
									? "border-primary bg-primary/5"
									: "border-border hover:border-primary/40"
							}`}
						>
							<div className="font-medium text-sm">{t.label}</div>
							<div className="mt-1 text-muted-foreground text-xs leading-relaxed">
								{t.hint}
							</div>
						</button>
					))}
				</div>
			</Card>

			{rules.length === 0 ? (
				<Card className="p-0">
					<EmptyState
						icon={Waypoints}
						title="No rules yet"
						description="A rule names one device to hand over. The Devices tab writes one for you from whatever the couch is sharing — that gives you a name-based rule, which keeps working after the couch reboots."
						action={
							<Button onClick={() => navigate("devices")}>
								Browse devices
							</Button>
						}
						className="py-14"
					/>
				</Card>
			) : (
				<div className="space-y-4">
					{rules.map((rule, i) => (
						<Card key={rule.id} className="space-y-4 p-5">
							<div className="flex items-center justify-between gap-4">
								<label className="flex items-center gap-2">
									<input
										type="checkbox"
										checked={rule.enabled !== false}
										onChange={(e) => update(i, { enabled: e.target.checked })}
									/>
									<span className="font-medium">{rule.id}</span>
								</label>
								<Button
									variant="ghost"
									size="sm"
									onClick={() => writeRules(rules.filter((_, j) => j !== i))}
								>
									<Trash2 className="size-4" />
									Remove
								</Button>
							</div>

							<div className="grid gap-4 sm:grid-cols-2">
								<Field
									label="Device name contains"
									hint="Case-insensitive. Survives reboots — prefer this."
									value={rule.match.name ?? ""}
									placeholder="DualSense"
									onChange={(v) => updateMatch(i, "name", v)}
								/>
								<Field
									label="…or exact address"
									hint="server.port, e.g. couch-deck.11. Changes when the couch reboots."
									value={rule.match.address ?? ""}
									placeholder="couch-deck.11"
									onChange={(v) => updateMatch(i, "address", v)}
								/>
								<Field
									label="Only for client"
									hint="Leave empty for any client."
									value={rule.forClient ?? ""}
									placeholder="Living Room"
									onChange={(v) =>
										update(
											i,
											v === "" ? { forClient: undefined } : { forClient: v },
										)
									}
								/>
								<Field
									label="Only for game"
									hint={
										trigger === "stream"
											? "App id, e.g. steam:244210. Leave empty for any."
											: "Only applies when handing over while streaming."
									}
									value={rule.forApp ?? ""}
									placeholder="steam:244210"
									onChange={(v) =>
										update(i, v === "" ? { forApp: undefined } : { forApp: v })
									}
								/>
							</div>
						</Card>
					))}
				</div>
			)}

			<Button
				variant="outline"
				onClick={() =>
					writeRules([
						...rules,
						{
							id: `rule-${rules.length + 1}`,
							match: {},
							enabled: true,
						} as VhRule,
					])
				}
			>
				<Plus className="size-4" />
				Add a rule by hand
			</Button>

			<SaveBar
				dirty={config.dirty}
				saving={config.saving}
				onSave={config.save}
				onDiscard={config.discard}
			/>
		</div>
	);
};
