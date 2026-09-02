#!/usr/bin/env bun
// Ops CLI on the kit's dispatcher — the same layer graph as the runner entry. Every verb is
// offline: only RTSS's profile and our journal are touched, never the host.
import * as fs from "node:fs";
import * as path from "node:path";
import { type CliCommand, runPluginCli } from "@punktfunk/plugin-kit";
import { Effect } from "effect";
import pkg from "../package.json" with { type: "json" };
import { RtssConfig } from "./config.js";
import { PLUGIN_NAME, type RtssServices, rtssLayer } from "./index.js";
import { RtssLimiter } from "./limiter.js";
import { capFor, describe } from "./profile.js";

const print = (line: string) => Effect.sync(() => console.log(line));

/** A real ACL check: opening for write is what the runner will do. */
const writable = (file: string): boolean => {
	try {
		fs.closeSync(fs.openSync(file, "r+"));
		return true;
	} catch {
		return false;
	}
};

const commands: Record<string, CliCommand<RtssServices>> = {
	doctor: {
		summary:
			"Check RTSS is installed and its Global profile is writable — exits non-zero if not",
		offline: true,
		run: () =>
			Effect.gen(function* () {
				const { installDir, enabled, offset } = yield* (yield* RtssConfig).load;
				const limiter = yield* RtssLimiter;
				const profile = yield* limiter.profile;
				const checks: ReadonlyArray<readonly [boolean, string, string]> = [
					[
						process.platform === "win32",
						"Windows host",
						"RTSS is Windows-only; this plugin idles elsewhere",
					],
					[
						fs.existsSync(path.join(installDir, "RTSS.exe")),
						`RTSS in ${installDir}`,
						"install RTSS, or set installDir in config.json",
					],
					[
						fs.existsSync(profile),
						"Global profile present",
						"start RTSS once so it writes its profiles",
					],
					[
						writable(profile),
						"Global profile writable by this account",
						`icacls "${profile}" /grant "NT AUTHORITY\\LocalService":M`,
					],
				];
				for (const [ok, label, remedy] of checks) {
					yield* print(`${ok ? "ok  " : "FAIL"}  ${label}`);
					if (!ok) yield* print(`        → ${remedy}`);
				}
				yield* print(
					"        the runner writes as NT AUTHORITY\\LocalService — grant that account, not yourself",
				);
				const pending = yield* limiter.pending;
				if (fs.existsSync(profile))
					yield* print(`\nlimit now: ${describe(yield* limiter.current)}`);
				yield* print(
					`config: ${enabled ? "enabled" : "disabled"}, offset ${offset}`,
				);
				if (pending !== undefined)
					yield* print(`restore pending: ${describe(pending)} — run: restore`);
				const failed = checks.filter(([ok]) => !ok).length;
				if (failed > 0)
					return yield* Effect.fail(new Error(`${failed} check(s) failed`));
			}),
	},
	cap: {
		summary:
			"Cap now as a stream at <hz> would (journals the current limit): cap <hz>",
		offline: true,
		run: (args) =>
			Effect.gen(function* () {
				const hz = Number(args[0]);
				if (!(hz > 0)) return yield* print("usage: cap <hz>");
				const { offset } = yield* (yield* RtssConfig).load;
				yield* print(
					yield* (yield* RtssLimiter).apply("manual", capFor(hz, offset)),
				);
			}),
	},
	restore: {
		summary: "Put the journaled limit back now",
		offline: true,
		run: () =>
			Effect.gen(function* () {
				const r = yield* (yield* RtssLimiter).restoreAll;
				yield* print(
					r === undefined ? "nothing to restore" : `restored ${describe(r)}`,
				);
			}),
	},
};

await runPluginCli({
	def: {
		name: PLUGIN_NAME,
		version: pkg.version,
		layer: rtssLayer,
		main: Effect.void,
	},
	commands,
});
