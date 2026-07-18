import { toast } from "@unom/ui/toast";
import { RefreshCw } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { getConfig, getPreview, type Preview, putConfig } from "../api.js";
import { Badge } from "../components/ui/badge.js";
import { Button } from "../components/ui/button.js";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "../components/ui/card.js";
import { platformOf } from "../hooks.js";

export const Games = () => {
	const [preview, setPreview] = useState<Preview>();
	const [loading, setLoading] = useState(false);
	const [showSkipped, setShowSkipped] = useState(false);

	const refresh = useCallback(() => {
		setLoading(true);
		getPreview()
			.then(setPreview)
			.catch((e) => toast.error(String(e)))
			.finally(() => setLoading(false));
	}, []);
	useEffect(refresh, [refresh]);

	const setExcluded = async (externalId: string, exclude: boolean) => {
		const config = await getConfig();
		const overrides = { ...config.gameOverrides };
		const current = overrides[externalId] ?? {};
		if (exclude) overrides[externalId] = { ...current, exclude: true };
		else {
			const { exclude: _drop, ...rest } = current;
			if (Object.keys(rest).length) overrides[externalId] = rest;
			else delete overrides[externalId];
		}
		await putConfig({ ...config, gameOverrides: overrides });
		toast.success(exclude ? "Excluded" : "Included");
		refresh();
	};

	if (!preview) {
		return (
			<Card className="p-6 text-muted-foreground">
				{loading ? "Scanning…" : "Loading…"}
			</Card>
		);
	}

	const { entries, report } = preview;
	const excluded = report.excluded ?? [];

	return (
		<>
			<Card>
				<CardHeader className="flex-row items-start justify-between gap-4">
					<div className="space-y-1.5">
						<CardTitle>Games ({entries.length})</CardTitle>
						<CardDescription>
							What will be reconciled into the library. Untick a title to
							exclude it; covers come from your art provider.
						</CardDescription>
					</div>
					<Button
						size="sm"
						variant="outline"
						disabled={loading}
						onClick={refresh}
					>
						<RefreshCw className="size-4" /> {loading ? "Scanning…" : "Rescan"}
					</Button>
				</CardHeader>
				<CardContent>
					{entries.length === 0 && excluded.length === 0 ? (
						<p className="py-8 text-center text-sm text-muted-foreground">
							No games found. Add ROM roots in Setup, then rescan.
						</p>
					) : (
						<div className="max-h-[520px] space-y-1 overflow-auto">
							{entries.map((e) => (
								<GameRow
									key={e.external_id}
									cover={e.art?.portrait ?? undefined}
									title={e.title}
									platform={platformOf(e.external_id)}
									detail={e.launch?.value}
									included
									onToggle={() => setExcluded(e.external_id, true)}
								/>
							))}
							{excluded.map((x) => (
								<GameRow
									key={x.external_id}
									title={x.title}
									platform={platformOf(x.external_id)}
									detail="excluded"
									included={false}
									muted
									onToggle={() => setExcluded(x.external_id, false)}
								/>
							))}
						</div>
					)}
				</CardContent>
			</Card>

			{report.skipped.length > 0 && (
				<Card>
					<CardHeader className="flex-row items-center justify-between">
						<CardTitle>Skipped ({report.skipped.length})</CardTitle>
						<Button
							size="sm"
							variant="ghost"
							onClick={() => setShowSkipped((s) => !s)}
						>
							{showSkipped ? "Hide" : "Show"}
						</Button>
					</CardHeader>
					{showSkipped && (
						<CardContent className="max-h-[320px] space-y-1 overflow-auto text-sm">
							{report.skipped.map((s) => (
								<div
									key={s.external_id}
									className="flex justify-between gap-4 border-b border-border py-1.5"
								>
									<span>{s.title}</span>
									<span className="text-muted-foreground">{s.reason}</span>
								</div>
							))}
						</CardContent>
					)}
				</Card>
			)}
		</>
	);
};

const GameRow = ({
	cover,
	title,
	platform,
	detail,
	included,
	muted,
	onToggle,
}: {
	cover?: string;
	title: string;
	platform: string;
	detail?: string;
	included: boolean;
	muted?: boolean;
	onToggle: () => void;
}) => (
	<div
		className={`flex items-center gap-3 rounded-md px-2 py-1.5 hover:bg-secondary/40 ${muted ? "opacity-55" : ""}`}
	>
		{cover ? (
			<img
				src={cover}
				alt={`${title} cover`}
				loading="lazy"
				className="h-14 w-10 shrink-0 rounded object-cover ring-1 ring-border"
			/>
		) : (
			<span className="h-14 w-10 shrink-0 rounded bg-secondary ring-1 ring-border" />
		)}
		<span className="min-w-0 flex-1">
			<span className="block truncate text-sm font-medium">{title}</span>
			<span
				className="block truncate font-mono text-xs text-muted-foreground"
				title={detail}
			>
				{detail}
			</span>
		</span>
		<Badge variant="outline">{platform}</Badge>
		<input
			type="checkbox"
			className="ml-1"
			checked={included}
			onChange={onToggle}
			aria-label={included ? "Exclude" : "Include"}
		/>
	</div>
);
