// Systems: one row per system that has games — its emulator and whether it is ready to play.
// The emulator is the host's best copy unless the person picks another.

import { useAtomRefresh, useAtomValue } from "@effect/atom-react";
import type { SystemView } from "@rom-manager/contract";
import { SettingsRow } from "@unom/app-ui/settings";
import {
	Accordion,
	AccordionContent,
	AccordionItem,
	AccordionTrigger,
} from "@unom/ui/accordion";
import { Badge } from "@unom/ui/badge";
import { Button } from "@unom/ui/button";
import { EmptyState } from "@unom/ui/empty-state";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@unom/ui/form/select";
import { Skeleton } from "@unom/ui/skeleton";
import { toast } from "@unom/ui/toast";
import { Cpu } from "lucide-react";
import { CommitInput } from "@/components/commit-input";
import { Gate } from "@/components/gate";
import { askInstall, patchSystem, systemsAtom, useAction } from "@/data/atoms";
import { plural } from "@/lib/format";
import type { PageProps } from "@/routes";

const AUTO = "auto";
const COPY: Record<string, string> = {
	managed: "installed by Punktfunk",
	flatpak: "Flatpak",
	native: "found",
	portable: "found",
	adopted: "your copy",
};

type Tone = "success" | "warn" | "secondary";
const Chip = ({ tone, children }: { tone: Tone; children: string }) => (
	<Badge variant={tone} size="sm" dot>
		{children}
	</Badge>
);

const FIRMWARE: Record<string, [Tone, string] | undefined> = {
	ok: ["success", "firmware"],
	missing: ["warn", "firmware missing"],
	wrong: ["warn", "firmware not a known dump"],
};

const Readiness = ({ s }: { s: SystemView }) => {
	const choice = s.emulators.find((e) => e.id === s.emulator);
	const fw = FIRMWARE[s.firmware];
	return (
		<div className="flex flex-wrap gap-1.5">
			<Chip tone={choice?.copy ? "success" : "warn"}>
				{choice?.copy ? "emulator" : "no emulator"}
			</Chip>
			{fw && <Chip tone={fw[0]}>{fw[1]}</Chip>}
			<Chip tone={s.saves ? "success" : "secondary"}>
				{s.saves ? "saves sync" : "saves stay here"}
			</Chip>
			{s.addons.length > 0 && <Chip tone="success">updates and DLC</Chip>}
		</div>
	);
};

const Details = ({ s }: { s: SystemView }) => {
	const patch = useAction(patchSystem, "Couldn't change the system.");
	const ask = useAction(askInstall, "Couldn't ask the host to install it.");
	const choice = s.emulators.find((e) => e.id === s.emulator);
	const offered = !choice?.copy
		? (s.emulators.find((e) => e.id === s.emulator && e.offered) ??
			s.emulators.find((e) => e.offered))
		: undefined;
	const best = s.emulators.find((e) => e.copy)?.name ?? s.emulators[0]?.name;
	return (
		<div className="space-y-1 pb-2">
			<SettingsRow
				label="Emulator"
				description="Automatic picks the best copy on this host."
			>
				<Select
					value={s.chosen ? s.emulator : AUTO}
					onValueChange={(v) =>
						void patch({
							params: { id: s.id },
							payload: { emulator: v === AUTO ? null : v },
						})
					}
				>
					<SelectTrigger className="w-64" aria-label="Emulator">
						<SelectValue />
					</SelectTrigger>
					<SelectContent>
						<SelectItem value={AUTO}>
							Automatic{best ? ` (${best})` : ""}
						</SelectItem>
						{s.emulators.map((e) => (
							<SelectItem key={e.id} value={e.id}>
								{e.name} — {e.copy ? (COPY[e.copy] ?? e.copy) : "not here"}
							</SelectItem>
						))}
					</SelectContent>
				</Select>
			</SettingsRow>
			{!choice?.copy && (
				<div className="flex flex-wrap items-center gap-3 py-2 text-sm">
					{choice?.request === "pending" ? (
						<span className="text-muted-foreground">
							Waiting for your OK in the console, under Library → Sources.
						</span>
					) : offered ? (
						<Button
							size="sm"
							onClick={() =>
								void ask({
									params: { id: s.id },
									payload: { emulator: offered.id },
								}).then((r) => {
									if (r)
										toast.success("Asked the host", {
											description:
												"Allow the install in the console, under Library → Sources.",
										});
								})
							}
						>
							Ask to install {offered.name}
						</Button>
					) : (
						<span className="text-muted-foreground">
							This host can't install one
							{choice?.noInstall ? `: ${choice.noInstall}` : "."} Install it
							yourself; it is found on the next sync.
						</span>
					)}
				</div>
			)}
			{s.firmwareNote && (
				<SettingsRow
					label="Firmware"
					description="Put it in a library folder's bios folder, or keep it on the RomM server."
				>
					<span className="text-sm">{s.firmwareNote}</span>
				</SettingsRow>
			)}
			{s.core !== null && (
				<SettingsRow label="Core" description="The RetroArch core it loads.">
					<span className="font-mono text-sm">{s.core}</span>
				</SettingsRow>
			)}
			<SettingsRow
				label="Extra arguments"
				description="Added for every game of the system in an emulator you added yourself; the host starts its own without them. Advanced."
			>
				<CommitInput
					key={s.extraArgs ?? ""}
					label="Extra arguments"
					className="font-mono"
					value={s.extraArgs}
					onCommit={(extraArgs) =>
						void patch({ params: { id: s.id }, payload: { extraArgs } })
					}
				/>
			</SettingsRow>
		</div>
	);
};

const PageSkeleton = () => (
	<div className="space-y-2">
		{Array.from({ length: 5 }, (_, i) => (
			<Skeleton key={i} className="h-16" />
		))}
	</div>
);

export const SystemsPage = ({ navigate }: PageProps) => {
	const result = useAtomValue(systemsAtom);
	const retry = useAtomRefresh(systemsAtom);
	return (
		<Gate result={result} skeleton={<PageSkeleton />} retry={retry}>
			{(systems) =>
				systems.length === 0 ? (
					<EmptyState
						icon={Cpu}
						title="No systems yet"
						description="A system shows here once a source has games for it."
						action={
							<Button variant="outline" onClick={() => navigate("sources")}>
								Open Sources
							</Button>
						}
					/>
				) : (
					<Accordion type="multiple" className="space-y-2">
						{systems.map((s) => {
							const choice = s.emulators.find((e) => e.id === s.emulator);
							return (
								<AccordionItem
									key={s.id}
									value={s.id}
									className="rounded-card border border-border bg-card px-4"
								>
									<AccordionTrigger className="gap-4 hover:no-underline">
										<div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-4 gap-y-2 text-left">
											<div className="w-44 min-w-0">
												<div className="truncate font-medium">{s.name}</div>
												<div className="text-xs text-muted-foreground">
													{plural(s.games, "game")}
												</div>
											</div>
											<div className="w-48 min-w-0 text-sm">
												<div className="truncate">
													{choice?.name ?? s.emulator}
												</div>
												<div className="text-xs text-muted-foreground">
													{choice?.copy
														? (COPY[choice.copy] ?? choice.copy)
														: "not on this host"}
													{s.chosen ? " · your choice" : ""}
												</div>
											</div>
											<Readiness s={s} />
										</div>
									</AccordionTrigger>
									<AccordionContent>
										<Details s={s} />
									</AccordionContent>
								</AccordionItem>
							);
						})}
					</Accordion>
				)
			}
		</Gate>
	);
};
