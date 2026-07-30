// The IPC service: one backend chosen by platform, every call serialized.
//
// Serialization is strictly required on the exec backend (shared FIFOs) and kept on the pipe
// backend too — VirtualHere's own state transitions are not obviously concurrency-safe and we
// gain nothing from parallel verbs (design §5).

import type {
	ConfigParseError,
	ConfigPermissionError,
} from "@punktfunk/plugin-kit";
import { Context, Effect, Layer, Semaphore } from "effect";
import { VhConfig } from "../services/config.js";
import { makeExecBackend, resolveBinary } from "./exec.js";
import { pipeBackend } from "./pipe.js";
import { type VhIpcBackend, type VhIpcError, VhVerbRejected } from "./types.js";

export { KNOWN_BINARIES, resolveBinary } from "./exec.js";
export { PIPE_PATH } from "./pipe.js";
export * from "./types.js";

export interface VhIpcService {
	readonly kind: VhIpcBackend["kind"];
	/** Send a verb, get the raw reply. Serialized against every other call. */
	readonly send: (verb: string) => Effect.Effect<string, VhIpcError>;
	/**
	 * Send a verb that is expected to be accepted, and reject the reply if VirtualHere
	 * refused it. `USE` / `STOP USING` answer `OK` or `FAILED` / `ERROR: …`.
	 */
	readonly command: (
		verb: string,
	) => Effect.Effect<string, VhIpcError | VhVerbRejected>;
}

/** VirtualHere's reply vocabulary for a command verb (client_api). */
const isRefusal = (reply: string): boolean => {
	const head = reply.trim().split(/\r?\n/, 1)[0]?.trim() ?? "";
	return /^(FAILED|ERROR\b)/i.test(head);
};

export class VhIpc extends Context.Service<VhIpc, VhIpcService>()(
	"virtualhere/VhIpc",
) {
	static readonly layer: Layer.Layer<
		VhIpc,
		ConfigParseError | ConfigPermissionError,
		VhConfig
	> = Layer.effect(VhIpc)(
		Effect.gen(function* () {
			const config = yield* VhConfig;
			const current = yield* config.load;
			const backend: VhIpcBackend =
				process.platform === "win32"
					? pipeBackend
					: makeExecBackend(resolveBinary(current.clientBinary));

			// One permit: every verb is serialized, process-wide.
			const gate = yield* Semaphore.make(1);
			const send = (verb: string) => gate.withPermits(1)(backend.send(verb));

			return {
				kind: backend.kind,
				send,
				command: (verb: string) =>
					send(verb).pipe(
						Effect.flatMap((reply) =>
							isRefusal(reply)
								? Effect.fail(new VhVerbRejected({ verb, reply: reply.trim() }))
								: Effect.succeed(reply),
						),
					),
			} satisfies VhIpcService;
		}),
	);
}
