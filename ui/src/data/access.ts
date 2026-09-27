// Shared folder-access requests: pages send paths to the plugin's API and report only
// the host-facing outcome; grant state itself lives on the host.
import { useAtomSet } from "@effect/atom-react";
import { toast } from "@unom/ui/toast";
import { Cause, Exit } from "effect";
import { useCallback } from "react";
import { errorText } from "@/lib/errors";
import { requestAccess } from "./atoms";

/** A folder, or one the plugin must also write into (a RomM download folder). */
export type AccessAsk =
	| string
	| { readonly path: string; readonly write?: boolean };

export const useFolderAccessRequest = () => {
	const request = useAtomSet(requestAccess, { mode: "promiseExit" });
	return useCallback(
		(paths: ReadonlyArray<AccessAsk>) => {
			if (paths.length === 0) return;
			void request({ payload: { paths: [...paths] } }).then((exit) => {
				if (!Exit.isSuccess(exit)) {
					toast.error("Couldn't request folder access", {
						description: errorText(Cause.squash(exit.cause)),
					});
					return;
				}
				const outcomes = exit.value.outcomes;
				if (outcomes.some((o) => o.outcome === "pending")) {
					toast.success("Access request sent");
				} else if (outcomes.some((o) => o.outcome === "granted")) {
					toast.success("Folder access is already allowed");
				} else {
					toast.error("The host did not create an access request");
				}
			});
		},
		[request],
	);
};
