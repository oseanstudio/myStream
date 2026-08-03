// Linux/macOS backend: shell out to the vendor binary's `-t` one-shot.
//
// WHY NOT THE PIPE HERE (design §5): on these platforms the IPC is two FIFOs —
// `/tmp/vhclient` for requests and `/tmp/vhclient_response` for replies. The response FIFO
// is a process-agnostic global with no correlation id, so opening it ourselves would race
// every other consumer on the box (the tray app, an operator's own script) and silently eat
// their replies. The vendor binary is the only thing that knows the framing, and their docs
// confirm non-root can drive the daemon — which suits the `systemctl --user` runner.
//
// ⚠ Those FIFOs live in `/tmp`, so the runner must be able to SEE the real `/tmp`. The
// `punktfunk-scripting` systemd unit used to set `PrivateTmp=yes`, which gave it a private
// namespace: the binary launched fine and could then never reach the daemon behind it, which
// presents as timeouts on a box where `vhclient` works perfectly in a shell. Fixed host-side
// 2026-08-03; check it first if these symptoms come back.
import { execFile } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import { Effect } from "effect";
import { IPC_TIMEOUT_MS, type VhIpcBackend, VhIpcError } from "./types.js";

/**
 * Client binary names we resolve from PATH, per platform, in preference order.
 *
 * ALL of them are tried — the list is architecture variants and exactly one normally exists on a
 * given box. (Until 2026-08-03 only the first was ever used, so an ARM Linux host with a correctly
 * installed `vhclientarm64` was told to install the client it already had.)
 */
export const KNOWN_BINARIES: readonly string[] =
	process.platform === "darwin"
		? ["vhclientosx"]
		: ["vhclientx86_64", "vhclientarm64", "vhclienti386", "vhclientarmhf"];

/**
 * Where the vendor binary is, or why we cannot say.
 *
 * Deliberately NOT a thrown error or a failed layer: a missing client is the ordinary state of a
 * fresh install (VirtualHere is sold separately and installed by hand), and taking the plugin down
 * for it would lose the console page that explains the problem. The reason rides along to the
 * first `send`, where it surfaces as a normal `VhIpcError` — which is what the diagnostics ladder
 * already renders, with a remedy, in the Diagnostics tab and in `doctor`.
 */
export type BinaryResolution =
	| { readonly kind: "resolved"; readonly binary: string }
	| { readonly kind: "unresolved"; readonly reason: string };

/** An existing, executable regular file? */
const isExecutableFile = (file: string): boolean => {
	try {
		if (!fs.statSync(file).isFile()) return false;
		fs.accessSync(file, fs.constants.X_OK);
		return true;
	} catch {
		return false;
	}
};

/** The first [`KNOWN_BINARIES`] entry that resolves to an executable on `PATH`. */
const probePath = (): string | undefined => {
	const dirs = (process.env.PATH ?? "")
		.split(path.delimiter)
		.filter((d) => d !== "");
	for (const name of KNOWN_BINARIES) {
		for (const dir of dirs) {
			const candidate = path.join(dir, name);
			if (isExecutableFile(candidate)) return candidate;
		}
	}
	return undefined;
};

/**
 * Resolve the client binary: an operator-supplied `clientBinary` when given, else a PATH probe.
 *
 * An operator-supplied path **must be absolute**, and anything else is rejected rather than
 * executed (design §11) — a bare name would be resolved out of the *runner's* PATH, which is not
 * the PATH of the shell the operator tested in and which they cannot see. That rule was documented
 * here and in the README from the start but never actually implemented; it is now.
 */
export const resolveBinary = (configured?: string): BinaryResolution => {
	if (configured !== undefined && configured !== "") {
		if (!path.isAbsolute(configured)) {
			return {
				kind: "unresolved",
				reason:
					`clientBinary must be an absolute path — got "${configured}". A bare name would be ` +
					`resolved from the plugin runner's PATH, not the PATH of the shell you tested in. ` +
					`Use the full path (e.g. /usr/local/bin/${KNOWN_BINARIES[0]}), or remove the setting ` +
					`and let the plugin find the client itself.`,
			};
		}
		if (!isExecutableFile(configured)) {
			return {
				kind: "unresolved",
				reason:
					`clientBinary "${configured}" is not an executable file — check the path, and that ` +
					`the account running the plugin runner is allowed to execute it.`,
			};
		}
		return { kind: "resolved", binary: configured };
	}
	const found = probePath();
	return found !== undefined
		? { kind: "resolved", binary: found }
		: {
				kind: "unresolved",
				reason:
					`no VirtualHere client found on PATH (looked for ${KNOWN_BINARIES.join(", ")}). ` +
					`Install the VirtualHere client, or set clientBinary to its absolute path.`,
			};
};

export const makeExecBackend = (
	resolution: BinaryResolution,
): VhIpcBackend => ({
	kind: "exec",
	send: (verb) =>
		resolution.kind === "unresolved"
			? Effect.fail(new VhIpcError({ verb, reason: resolution.reason }))
			: Effect.callback<string, VhIpcError>((resume) => {
					const binary = resolution.binary;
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
													? `${binary} vanished between resolution and use — was the VirtualHere client uninstalled?`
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
