import type { Meta, StoryObj } from "@storybook/react-vite";
import { type FC, type ReactNode, useState } from "react";
import { Callout } from "../callout";
import { DialogsProvider } from "../confirm-dialog";
import { CopyField } from "../copy";
import { QueryState } from "../query-state";
import { Segmented } from "../segmented";
import { ApiTokens, type ApiTokensLabels } from "./index";

const meta: Meta<typeof ApiTokens> = {
	title: "api-tokens/ApiTokens",
	component: ApiTokens,
};

export default meta;

type Story = StoryObj<typeof ApiTokens>;

const COPY = { copy: "Kopieren", copied: "Kopiert" };
const LABELS: ApiTokensLabels = {
	form: "Neuer Token",
	name: "Name",
	namePlaceholder: "Zum Beispiel: Claude auf meinem Laptop",
	expiry: "Läuft ab",
	create: "Token erstellen",
	created: "Dein Token. Kopier ihn jetzt, er erscheint nur dieses eine Mal",
	copy: COPY,
	list: "Deine Token",
	none: "Noch keine Token",
	revoke: "Widerrufen",
	revokeTitle: (name) => `${name} widerrufen?`,
	revokeBody: "Agenten, die ihn benutzen, kommen sofort nicht mehr hinein",
	use: "Verwenden",
};

const State: FC<{
	isLoading: boolean;
	error: unknown;
	refetch: () => void;
	children: ReactNode;
}> = (props) => (
	<QueryState
		labels={{
			loading: "Lädt…",
			failed: "Die Token ließen sich nicht laden",
			retry: "Erneut versuchen",
		}}
		{...props}
	/>
);

const Page: FC<{ limited?: boolean; refuse?: boolean }> = ({
	limited,
	refuse,
}) => {
	const [rows, setRows] = useState([
		{ id: "1", name: "Claude auf dem Laptop" },
		{
			id: "2",
			name: "Nachtlauf im Büro mit einem Namen, der abgeschnitten wird",
		},
	]);
	const [failed, setFailed] = useState<string>();
	const [access, setAccess] = useState("full");
	return (
		<DialogsProvider
			labels={{ cancel: "Abbrechen", confirm: "Bestätigen", save: "Speichern" }}
		>
			<div className="flex max-w-3xl flex-col gap-card">
				{failed && <Callout tone="error">{failed}</Callout>}
				<ApiTokens
					list={{
						data: rows,
						isLoading: false,
						error: null,
						refetch: () => {},
					}}
					QueryState={State}
					facts={() => ["Erstellt vor 3 Tagen", "Nie benutzt", "Läuft nie ab"]}
					expiries={[
						{ days: null, label: "Nie" },
						{ days: 30, label: "In 30 Tagen" },
					]}
					maxName={60}
					scopes={
						limited && (
							<div className="grid gap-2">
								<p className="text-sm font-medium">Zugriff</p>
								<Segmented
									label="Zugriff"
									value={access}
									onPick={setAccess}
									options={[
										["full", "Voll"],
										["limited", "Eingeschränkt"],
									]}
								/>
							</div>
						)
					}
					blocked={access === "limited"}
					onCreate={async ({ name }) => {
						setRows((r) => [{ id: String(r.length + 1), name }, ...r]);
						return "demo_9Jr2nVb0TqkXw4sYc7LhZ1mEaPf6GdUo";
					}}
					onRevoke={async ({ id }) => {
						if (refuse) throw new Error("refused");
						setRows((r) => r.filter((t) => t.id !== id));
					}}
					onFail={() => setFailed("Der Token ließ sich nicht widerrufen")}
					labels={LABELS}
				>
					{(fresh) => (
						<div className="space-y-2">
							<p>In einem MCP-Client eintragen, etwa in Claude Code:</p>
							<CopyField
								multiline
								labels={COPY}
								value={`claude mcp add --transport http demo \\\n  https://example.com/api/mcp \\\n  --header "Authorization: Bearer ${fresh ?? "demo_…"}"`}
							/>
						</div>
					)}
				</ApiTokens>
			</div>
		</DialogsProvider>
	);
};

export const Default: Story = { render: () => <Page /> };

/** What a token may do sits between its name and the button. */
export const WithScopes: Story = { render: () => <Page limited /> };

/** The server refuses to revoke: the page says so and the token stays in the list. */
export const RevokeRefused: Story = { render: () => <Page refuse /> };
