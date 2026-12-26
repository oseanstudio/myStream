"use client";

import { InputText } from "@unom/ui/form/input-text";
import { Label } from "@unom/ui/form/label";
import { cn } from "@unom/ui/lib/utils";
import { motion } from "motion/react";
import {
	type ComponentType,
	type FormEvent,
	type ReactNode,
	useId,
	useState,
} from "react";
import { Button } from "../button";
import { Card, CardContent, CardHeader, CardTitle } from "../card";
import { useDialogs } from "../confirm-dialog";
import { CopyField, type CopyLabels } from "../copy";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "../select";
import { ROW, ROW_GAP, staggerProps } from "../stagger";

export type ApiTokensLabels = {
	/** The heading over the form, e.g. "New token". */
	form: string;
	name: string;
	namePlaceholder?: string;
	expiry: string;
	create: string;
	/** Over the new token: it is shown this once, e.g. "Copy it now, it's shown only once". */
	created: string;
	copy: CopyLabels;
	/** The heading over the list, e.g. "Your tokens". */
	list: string;
	/** The list without a token. */
	none: string;
	revoke: string;
	/** The question before a token is revoked, and what follows from it. */
	revokeTitle: (name: string) => string;
	revokeBody: string;
	/** The heading over `children`, e.g. "Use it". */
	use: string;
};

/**
 * A person's API tokens in three cards: make one and see it this once, the list with Revoke, and
 * how to use one. It asks no server: the app passes its query, two calls and every word. Needs
 * `DialogsProvider` above it, for the question before a token goes.
 *
 * The cards are siblings, so they belong straight in the page's `gap-card` column.
 */
export function ApiTokens<T extends { id: string; name: string }>({
	list,
	QueryState,
	facts,
	expiries,
	maxName,
	scopes,
	blocked = false,
	onCreate,
	onRevoke,
	onFail,
	onCopy,
	labels,
	children,
}: {
	/** The query for the person's tokens. */
	list: {
		data?: readonly T[];
		isLoading: boolean;
		error: unknown;
		refetch: () => void;
	};
	/** The app's own binding of `query-state`, around the list. */
	QueryState: ComponentType<{
		isLoading: boolean;
		error: unknown;
		refetch: () => void;
		children: ReactNode;
	}>;
	/** A token's quiet line: when it was made, last used, ends, and what it may do. */
	facts: (token: T) => readonly string[];
	/** How long a token may live; the first one is preset. `null` days never end. */
	expiries: readonly { days: number | null; label: string }[];
	maxName: number;
	/** What the token may do, under the name; the app holds the choice. */
	scopes?: ReactNode;
	/** The choice in `scopes` makes no token, e.g. nothing is picked. */
	blocked?: boolean;
	/** Makes the token and resolves to its text. A rejection keeps the form and goes to `onFail`. */
	onCreate: (draft: { name: string; days: number | null }) => Promise<string>;
	onRevoke: (token: T) => Promise<unknown>;
	/** Tells the person what failed. Required: a token that was not revoked still works. */
	onFail: (error: unknown, what: "create" | "revoke") => void;
	/** After a try to copy the new token: `false` when the browser refused. */
	onCopy?: (copied: boolean) => void;
	labels: ApiTokensLabels;
	/** How to use a token: called with the one just made, else `null`. */
	children: (fresh: string | null) => ReactNode;
}) {
	const id = useId();
	const { confirm } = useDialogs();
	const [name, setName] = useState("");
	const [expiry, setExpiry] = useState(String(expiries[0]?.days));
	const [creating, setCreating] = useState(false);
	const [fresh, setFresh] = useState<string | null>(null);
	const [revoking, setRevoking] = useState<string | null>(null);
	const life = expiries.find((x) => String(x.days) === expiry);
	const ready = !!name.trim() && !!life && !blocked && !creating;

	const create = async (e: FormEvent) => {
		e.preventDefault();
		if (!ready) return;
		setCreating(true);
		try {
			setFresh(await onCreate({ name, days: life.days }));
			setName("");
		} catch (error) {
			onFail(error, "create");
		} finally {
			setCreating(false);
		}
	};

	const revoke = async (token: T) => {
		const sure = await confirm({
			title: labels.revokeTitle(token.name),
			description: labels.revokeBody,
			confirmLabel: labels.revoke,
			destructive: true,
		});
		if (!sure) return;
		setRevoking(token.id);
		try {
			await onRevoke(token);
		} catch (error) {
			onFail(error, "revoke");
		} finally {
			setRevoking(null);
		}
	};

	return (
		<>
			<Card>
				<CardHeader>
					<CardTitle>{labels.form}</CardTitle>
				</CardHeader>
				<CardContent className="space-y-4">
					<form
						onSubmit={create}
						className={cn(
							"grid gap-3 sm:items-end",
							scopes
								? "gap-y-4 sm:grid-cols-[minmax(0,1fr)_11rem]"
								: "sm:grid-cols-[minmax(0,1fr)_11rem_auto]",
						)}
					>
						<div className="grid gap-2">
							<Label htmlFor={`${id}-name`}>{labels.name}</Label>
							<InputText
								id={`${id}-name`}
								autoComplete="off"
								value={name}
								maxLength={maxName}
								placeholder={labels.namePlaceholder}
								onChange={(e) => setName(e.target.value)}
							/>
						</div>
						{/* grid, not space-y: the Select's hidden native <select> would take the
						    trigger's margin. */}
						<div className="grid gap-2">
							<Label htmlFor={`${id}-expiry`}>{labels.expiry}</Label>
							<Select value={expiry} onValueChange={setExpiry}>
								<SelectTrigger id={`${id}-expiry`}>
									<SelectValue />
								</SelectTrigger>
								<SelectContent>
									{expiries.map((x) => (
										<SelectItem key={x.label} value={String(x.days)}>
											{x.label}
										</SelectItem>
									))}
								</SelectContent>
							</Select>
						</div>
						{scopes && <div className="col-span-full grid gap-4">{scopes}</div>}
						<Button
							type="submit"
							size={scopes ? "default" : "input"}
							className={scopes ? "justify-self-start" : undefined}
							disabled={!ready}
							aria-busy={creating}
						>
							{labels.create}
						</Button>
					</form>
					{fresh && (
						<div role="status" className="space-y-2">
							<p className="text-sm font-medium">{labels.created}</p>
							<CopyField
								multiline
								value={fresh}
								labels={labels.copy}
								onCopy={onCopy}
							/>
						</div>
					)}
				</CardContent>
			</Card>

			<Card>
				<CardHeader>
					<CardTitle>{labels.list}</CardTitle>
				</CardHeader>
				<CardContent>
					<QueryState
						isLoading={list.isLoading}
						error={list.error}
						refetch={list.refetch}
					>
						{list.data?.length ? (
							<motion.ul {...staggerProps(ROW_GAP)} className="-my-3 divide-y">
								{list.data.map((token) => (
									<motion.li
										key={token.id}
										variants={ROW}
										className="flex items-center justify-between gap-3 py-3"
									>
										<div className="min-w-0 flex-1 space-y-1">
											<p className="truncate text-sm font-medium">
												{token.name}
											</p>
											<p className="flex flex-wrap gap-x-3 text-xs text-muted-foreground">
												{facts(token).map((fact) => (
													<span key={fact}>{fact}</span>
												))}
											</p>
										</div>
										<Button
											variant="ghost"
											size="sm"
											className="-me-3 shrink-0"
											disabled={revoking === token.id}
											onClick={() => void revoke(token)}
										>
											{labels.revoke}
										</Button>
									</motion.li>
								))}
							</motion.ul>
						) : (
							<p className="text-sm text-muted-foreground">{labels.none}</p>
						)}
					</QueryState>
				</CardContent>
			</Card>

			<Card>
				<CardHeader>
					<CardTitle>{labels.use}</CardTitle>
				</CardHeader>
				<CardContent className="space-y-4 text-sm">
					{children(fresh)}
				</CardContent>
			</Card>
		</>
	);
}
