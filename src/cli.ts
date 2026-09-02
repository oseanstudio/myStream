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
import { globalTemplate, RtssLimiter } from "./limiter.js";
import { capFor, describe } from "./profile.js";

const print = (line: string) => Effect.sync(() => console.log(line));

/** A real ACL check: open the profile for write, or create in its folder while it is not there yet. */
const writable = (file: string): boolean => {
	const probe = fs.existsSync(file)
		? file
		: path.join(path.dirname(file), `.pf-rtss-${process.pid}`);
	try {
		fs.closeSync(fs.openSync(probe, probe === file ? "r+" : "w"));
		if (probe !== file) fs.unlinkSync(probe);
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
						fs.existsSync(profile) || fs.existsSync(globalTemplate(installDir)),
						"Global profile or its template present",
						"reinstall RTSS — ProfileTemplates\\Global is missing",
					],
					[
						writable(profile),
						"Profiles folder writable by this account",
						`icacls "${path.dirname(profile)}" /grant "NT AUTHORITY\\LocalService:(OI)(CI)M"`,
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
