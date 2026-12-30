// Notices with the one thing to do about each: Home's "Needs you", and above the games when
// titles are missing from the library.
import type { Problem } from "@rom-manager/contract";
import { Button } from "@unom/ui/button";
import { toast } from "@unom/ui/toast";
import { TriangleAlert } from "lucide-react";
import { askInstall, useAction } from "@/data/atoms";
import { gameRoute, type PageProps } from "@/routes";

const ProblemRow = ({
	problem,
	navigate,
}: {
	problem: Problem;
	navigate: PageProps["navigate"];
}) => {
	const ask = useAction(askInstall, "Couldn't ask the host to install it.");
	const act = () => {
		const t = problem.target ?? "";
		const [kind, ...rest] = t.split(":");
		const value = rest.join(":");
		if (kind === "game") navigate(gameRoute(value));
		else if (kind === "system") navigate("systems");
		else if (kind === "source") navigate("sources");
		else if (kind === "settings") navigate("settings");
		else if (kind === "install") {
			const [system = "", emulator = ""] = rest;
			void ask({ params: { id: system }, payload: { emulator } }).then((r) => {
				if (r)
					toast.success("Asked the host", {
						description:
							"Allow the install in the console, under Library → Sources.",
					});
			});
		}
	};
	return (
		<li className="flex items-center gap-3 py-3">
			<TriangleAlert className="size-4 shrink-0 text-warn" />
			<span className="min-w-0 flex-1 text-sm">{problem.text}</span>
			{problem.action && (
				<Button size="sm" variant="outline" onClick={act}>
					{problem.action}
				</Button>
			)}
		</li>
	);
};

export const ProblemList = ({
	problems,
	navigate,
}: {
	problems: ReadonlyArray<Problem>;
	navigate: PageProps["navigate"];
}) => (
	<ul className="divide-y divide-border">
		{problems.map((p) => (
			<ProblemRow key={p.id} problem={p} navigate={navigate} />
		))}
	</ul>
);
