// Devices — what VirtualHere can see, and the one place a rule gets created.
//
// Rules are written from here on purpose: an operator picking a row gets a NAME-based rule,
// which survives the couch rebooting. Hand-typing an address is possible in the Rules page
// but is the brittle path, so it is not what the happy path offers.
import { useAtomRefresh, useAtomValue } from "@effect/atom-react";
import { Badge } from "@unom/ui/badge";
import { Button } from "@unom/ui/button";
import Card from "@unom/ui/card";
import { EmptyState } from "@unom/ui/empty-state";
import { Skeleton } from "@unom/ui/skeleton";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@unom/ui/table";
import { toast } from "@unom/ui/toast";
import type { RawConfig, VhDevice, VhRule } from "@virtualhere/contract";
import { RefreshCw, TriangleAlert, UsbIcon } from "lucide-react";
import { Gate } from "@/components/gate";
import { SaveBar } from "@/components/save-bar";
import { devicesAtom } from "@/data/atoms";
import { useConfigDraft } from "@/data/drafts";
import type { PageProps } from "@/routes";

const PageSkeleton = () => (
	<div className="space-y-4">
		<Skeleton className="h-8 w-48" />
		<Skeleton className="h-64" />
	</div>
);

/** A rule id derived from the device name: stable, readable, and unique against existing. */
const ruleIdFor = (device: VhDevice, taken: ReadonlySet<string>): string => {
	const base =
		device.name
			.toLowerCase()
			.replace(/[^a-z0-9]+/g, "-")
			.replace(/^-|-$/g, "")
			.slice(0, 24) || "device";
	if (!taken.has(base)) return base;
	for (let n = 2; ; n++) if (!taken.has(`${base}-${n}`)) return `${base}-${n}`;
};

export const DevicesPage = ({ navigate }: PageProps) => {
	const result = useAtomValue(devicesAtom);
	const refresh = useAtomRefresh(devicesAtom);
	const config = useConfigDraft();

	const rules: readonly VhRule[] =
		(config.draft.rules as readonly VhRule[] | undefined) ?? [];
	const takenIds = new Set(rules.map((r) => r.id));
	const matchedNames = new Set(
		rules
			.map((r) => r.match.name?.toLowerCase())
			.filter((n): n is string => n !== undefined),
	);

	const addRule = (device: VhDevice) => {
		const id = ruleIdFor(device, takenIds);
		const next: VhRule = { id, match: { name: device.name }, enabled: true };
		config.patch({
			rules: [...rules, next] as RawConfig["rules"],
		});
		toast.success(`Rule "${id}" added`, {
			description:
				"Save to apply, then scope it to a client or game if you like.",
		});
	};

	const covered = (d: VhDevice): boolean =>
		[...matchedNames].some((n) => d.name.toLowerCase().includes(n));

	return (
		<div className="space-y-6">
			<div className="flex items-center justify-between">
				<div>
					<h2 className="font-medium text-lg">Shared devices</h2>
					<p className="text-muted-foreground text-sm">
						Everything the VirtualHere client on this host can currently see.
					</p>
				</div>
				<Button variant="outline" size="sm" onClick={refresh}>
					<RefreshCw className="size-4" />
					Refresh
				</Button>
			</div>

			<Gate result={result} skeleton={<PageSkeleton />} retry={refresh}>
				{(payload) => (
					<>
						{payload.notRunningAsService ? (
							<Card className="flex items-start gap-3 border-warning/40 p-4">
								<TriangleAlert className="mt-0.5 size-4 shrink-0 text-warning" />
								<div className="text-sm">
									<div className="font-medium">
										The VirtualHere client is not running as a service
									</div>
									<p className="mt-1 text-muted-foreground">
										It will stop when the desktop session ends, which shows up
										as a device that stops being handed over at seemingly random
										times. Installing the client as a service requires a
										purchased VirtualHere server licence.
									</p>
								</div>
							</Card>
						) : null}

						<Card className="p-0">
							{payload.devices.length === 0 ? (
								<EmptyState
									icon={UsbIcon}
									title="No shared devices visible"
									description="Run a VirtualHere USB server on the couch and share the device. Servers on the same network are found automatically; otherwise add the couch by address, or use EasyFind if it is on another network."
									className="py-14"
								/>
							) : (
								<Table>
									<TableHeader>
										<TableRow>
											<TableHead>Device</TableHead>
											<TableHead>Server</TableHead>
											<TableHead>Address</TableHead>
											<TableHead>Status</TableHead>
											<TableHead />
										</TableRow>
									</TableHeader>
									<TableBody>
										{payload.devices.map((d) => (
											<TableRow key={d.address}>
												<TableCell className="font-medium">{d.name}</TableCell>
												<TableCell className="text-muted-foreground text-sm">
													{d.server ?? "—"}
												</TableCell>
												<TableCell className="font-mono text-muted-foreground text-xs">
													{d.address}
												</TableCell>
												<TableCell>
													{d.inUseBy !== undefined ? (
														<Badge variant="secondary">
															in use by {d.inUseBy}
														</Badge>
													) : (
														<Badge variant="outline">available</Badge>
													)}
												</TableCell>
												<TableCell className="text-right">
													{covered(d) ? (
														<Button
															variant="ghost"
															size="sm"
															onClick={() => navigate("rules")}
														>
															Has a rule
														</Button>
													) : (
														<Button
															variant="outline"
															size="sm"
															disabled={!config.loaded}
															onClick={() => addRule(d)}
														>
															Add rule
														</Button>
													)}
												</TableCell>
											</TableRow>
										))}
									</TableBody>
								</Table>
							)}
						</Card>
					</>
				)}
			</Gate>

			<SaveBar
				dirty={config.dirty}
				saving={config.saving}
				onSave={config.save}
				onDiscard={config.discard}
			/>
		</div>
	);
};
