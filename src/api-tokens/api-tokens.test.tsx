import { expect, mock, test } from "bun:test";
import type { ComponentProps, ReactElement, ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";

// The question before a revoke is `confirm-dialog`'s own; here the person always says yes.
mock.module("../confirm-dialog", () => ({
	useDialogs: () => ({ confirm: async () => true }),
}));
const { ApiTokens } = await import("./index");

type Props = ComponentProps<typeof ApiTokens>;
const LABELS: Props["labels"] = {
	form: "New token",
	name: "Name",
	expiry: "Expires",
	create: "Create token",
	created: "Copy it now",
	copy: { copy: "Copy", copied: "Copied" },
	list: "Your tokens",
	none: "No tokens yet",
	revoke: "Revoke",
	revokeTitle: (name) => `Revoke ${name}?`,
	revokeBody: "Agents using it stop working at once",
	use: "Use it",
};
const query = (data: { id: string; name: string }[]) => ({
	data,
	isLoading: false,
	error: null,
	refetch: () => {},
});
const page = (props: Partial<Props>) =>
	renderToStaticMarkup(
		<ApiTokens
			list={query([])}
			QueryState={({ children }) => <>{children}</>}
			facts={() => ["Never used"]}
			expiries={[{ days: 30, label: "In 30 days" }]}
			maxName={60}
			onCreate={async () => "t"}
			onRevoke={async () => {}}
			onFail={() => {}}
			labels={LABELS}
			{...props}
		>
			{(fresh) => `Bearer ${fresh ?? "t_…"}`}
		</ApiTokens>,
	);

/** Every element of a tree that is not rendered yet. */
const elements = (node: ReactNode): ReactElement<Record<string, unknown>>[] =>
	Array.isArray(node)
		? node.flatMap(elements)
		: node && typeof node === "object" && "props" in node
			? [node as never, ...elements((node.props as Props).children as never)]
			: [];

test("a revoke the server refuses reaches the person", async () => {
	let rows: ReactNode;
	const refused = new Error("no");
	const failed = new Promise((onFail) => {
		page({
			list: query([{ id: "1", name: "Laptop" }]),
			QueryState: ({ children }) => {
				rows = children;
				return null;
			},
			onRevoke: () => Promise.reject(refused),
			onFail: (...told) => onFail(told),
		});
	});
	const button = elements(rows).find((e) => e.props.onClick) as ReactElement<{
		onClick: () => void;
	}>;
	button.props.onClick();
	expect(await failed).toEqual([refused, "revoke"]);
});

test("a token's facts, the empty list and the placeholder for a token not made yet", () => {
	expect(page({})).toContain("No tokens yet");
	expect(page({})).toContain("Bearer t_…");
	expect(page({ list: query([{ id: "1", name: "Laptop" }]) })).toContain(
		"<span>Never used</span>",
	);
});

test("scopes sit in the form, with the button under them", () => {
	expect(page({ scopes: <p>May read</p> })).toMatch(
		/May read<\/p><\/div><button[^>]*justify-self-start/,
	);
});
