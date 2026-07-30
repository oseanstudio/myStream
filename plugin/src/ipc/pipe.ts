// Windows backend: talk `\\.\pipe\vhclient` directly.
//
// WHY NOT THE VENDOR CLI (design §5, M0 spike 2026-07-30 on the RTX box):
// `vhui64.exe -t "HELP"` never returned — killed at 15 s, 4 threads, ZERO bytes on stdout —
// both as NT AUTHORITY\LocalService (the plugin runner's principal) and in the interactive
// console session, so it is not a missing-desktop artifact. The pipe, by contrast,
// round-tripped perfectly from LocalService: HELP 2166 B, LIST 258 B, byte-identical to an
// elevated-admin baseline. We cannot build on a wrapper that does not return.
//
// This is SAFE here in a way it would not be on Linux: each connection to a Windows named
// pipe gets its own pipe instance, so request and response are correlated per connection.
// The uncorrelated shared-FIFO hazard is a Linux/macOS problem only — see exec.ts.
import * as net from "node:net";
import { Effect } from "effect";
import { IPC_TIMEOUT_MS, type VhIpcBackend, VhIpcError } from "./types.js";

export const PIPE_PATH = "\\\\.\\pipe\\vhclient";

/**
 * Milliseconds of quiet after the first byte before we call the reply complete. VirtualHere
 * does not frame its replies or close the connection per command, so "the reply has stopped
 * arriving" is the only end marker available. Replies are small and local; 120 ms is far
 * beyond a loopback pipe's inter-chunk gap.
 */
const QUIET_MS = 120;

const sendOverPipe =
	(pipePath: string) =>
	(verb: string): Effect.Effect<string, VhIpcError> =>
		Effect.callback<string, VhIpcError>((resume) => {
			const chunks: Buffer[] = [];
			let quiet: ReturnType<typeof setTimeout> | undefined;
			let settled = false;

			const socket = net.connect({ path: pipePath });

			const finish = (err?: VhIpcError) => {
				if (settled) return;
				settled = true;
				if (quiet) clearTimeout(quiet);
				socket.destroy();
				resume(
					err
						? Effect.fail(err)
						: Effect.succeed(Buffer.concat(chunks).toString("utf8")),
				);
			};

			const fail = (reason: string, cause?: unknown) =>
				finish(new VhIpcError({ verb, reason, cause }));

			socket.setTimeout(IPC_TIMEOUT_MS, () =>
				fail(
					chunks.length === 0
						? `no reply from ${pipePath} within ${IPC_TIMEOUT_MS}ms — is the VirtualHere client running?`
						: "the reply stalled mid-stream",
				),
			);
			socket.on("error", (cause) =>
				fail(
					`cannot reach ${pipePath} (${(cause as NodeJS.ErrnoException).code ?? "error"})`,
					cause,
				),
			);
			socket.on("connect", () => socket.write(`${verb}\n`));
			socket.on("data", (chunk: Buffer) => {
				chunks.push(chunk);
				if (quiet) clearTimeout(quiet);
				quiet = setTimeout(() => finish(), QUIET_MS);
			});
			// VirtualHere closing first is a complete reply, not a failure.
			socket.on("end", () => finish());

			return Effect.sync(() => {
				settled = true;
				if (quiet) clearTimeout(quiet);
				socket.destroy();
			});
		});

/** Exported for tests: point the backend at any socket path. */
export const makePipeBackend = (pipePath: string): VhIpcBackend => ({
	kind: "pipe",
	send: sendOverPipe(pipePath),
});

export const pipeBackend: VhIpcBackend = makePipeBackend(PIPE_PATH);
