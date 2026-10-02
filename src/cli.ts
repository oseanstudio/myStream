#!/usr/bin/env bun
// Ops CLI on the kit's dispatcher — the same layer graph as the runner entry. Every verb is
// offline: only RTSS's profile and our journal are touched, never the host.
import * as fs from "node:fs";
import * as path from "node:path";
import { type CliCommand, runPluginCli } from "@punktfunk/plugin-kit";
import { Effect } from "effect";
import pkg from "../package.json" with { type: "json" };
import {
	type Check,
	rtssRunning,
	runnerMayWrite,
	setupChecks,
} from "./checks.js";
import { RtssConfig } from "./config.js";
import { PLUGIN_NAME, type RtssServices, rtssLayer } from "./index.js";
import { globalTemplate, RtssLimiter } from "./limiter.js";
import { capFor, describe } from "./profile.js";

const print = (line: string) => Effect.sync(() => console.log(line));

const commands: Record<string, CliCommand<RtssServices>> = {
	doctor: {
		summary:
			"Check RTSS is installed, running, and writable by the runner — exits non-zero if not",
		offline: true,
		run: () =>
			Effect.gen(function* () {
				const { installDir, enabled, offset } = yield* (yield* RtssConfig).load;
				const limiter = yield* RtssLimiter;
				const profile = yield* limiter.profile;
				const checks: ReadonlyArray<Check> = [
					...setupChecks(
						installDir,
						profile,
						globalTemplate(installDir),
						yield* Effect.promise(() => runnerMayWrite(path.dirname(profile))),
					),
					{
						ok: yield* Effect.promise(rtssRunning),
						label: "RTSS running",
						remedy:
							"start RTSS and turn on its Start with Windows; it enforces the cap inside the game",
					},
				];
				for (const { ok, label, remedy } of checks) {
					yield* print(
						`${ok === undefined ? "??  " : ok ? "ok  " : "FAIL"}  ${label}`,
					);
					if (ok === false) yield* print(`        → ${remedy}`);
				}
				const pending = yield* limiter.pending;
				yield* print(
					fs.existsSync(profile)
						? `\nlimit now: ${describe(yield* limiter.current)}`
						: "\nno Global profile yet — the first stream seeds it from the template",
				);
				yield* print(
					`config: ${enabled ? "enabled" : "disabled"}, offset ${offset}`,
				);
				if (pending !== undefined)
					yield* print(`restore pending: ${describe(pending)} — run: restore`);
				const failed = checks.filter(({ ok }) => ok === false).length;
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
