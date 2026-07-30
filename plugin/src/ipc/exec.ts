// Linux/macOS backend: shell out to the vendor binary's `-t` one-shot.
//
// WHY NOT THE PIPE HERE (design §5): on these platforms the IPC is two FIFOs —
// `/tmp/vhclient` for requests and `/tmp/vhclient_response` for replies. The response FIFO
// is a process-agnostic global with no correlation id, so opening it ourselves would race
// every other consumer on the box (the tray app, an operator's own script) and silently eat
// their replies. The vendor binary is the only thing that knows the framing, and their docs
// confirm non-root can drive the daemon — which suits the `systemctl --user` runner.
import { execFile } from "node:child_process";
import { Effect } from "effect";
import { IPC_TIMEOUT_MS, type VhIpcBackend, VhIpcError } from "./types.js";

/**
 * Client binary names we will resolve from PATH, per platform. An operator-supplied
 * `clientBinary` must be an absolute path; anything else is rejected rather than executed,
 * so config cannot point us at an arbitrary name picked up from a hostile PATH (design §11).
 */
export const KNOWN_BINARIES: readonly string[] =
	process.platform === "darwin"
		? ["vhclientosx"]
		: ["vhclientx86_64", "vhclientarm64", "vhclienti386", "vhclientarmhf"];

export const resolveBinary = (configured?: string): string => {
	if (configured !== undefined && configured !== "") return configured;
	return KNOWN_BINARIES[0] as string;
};

export const makeExecBackend = (binary: string): VhIpcBackend => ({
	kind: "exec",
	send: (verb) =>
		Effect.callback<string, VhIpcError>((resume) => {
			// argv, never a shell string — operator config never reaches a shell.
			const child = execFile(
				binary,
				["-t", verb],
				{ timeout: IPC_TIMEOUT_MS, windowsHide: true },
				(err, stdout, stderr) => {
					if (err) {
						const code = (err as NodeJS.ErrnoException).code;
						resume(
							Effect.fail(
								new VhIpcError({
									verb,
									reason:
										code === "ENOENT"
											? `${binary} not found — install the VirtualHere client or set clientBinary`
											: `${binary} failed (${code ?? "error"})${stderr ? `: ${stderr.trim()}` : ""}`,
									cause: err,
								}),
							),
						);
						return;
					}
					resume(Effect.succeed(stdout));
				},
			);
			return Effect.sync(() => {
				child.kill();
			});
		}),
});
