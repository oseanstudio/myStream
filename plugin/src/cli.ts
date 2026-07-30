#!/usr/bin/env bun
// Ops CLI on the kit's dispatcher — the same layer graph as the plugin entry, so every
// command sees exactly the services the runner runs. Everything here is offline (the host
// is not consulted); `doctor` is the one to ask a user to paste into a support thread.
import { type CliCommand, runPluginCli } from "@punktfunk/plugin-kit";
import { Effect } from "effect";
import pkg from "../package.json" with { type: "json" };
import { describeMatch, resolveMatch } from "./domain/match.js";
import { listSaysNotAService } from "./domain/parse.js";
import { PLUGIN_NAME } from "./index.js";
import { VhIpc } from "./ipc/index.js";
import { type VhServices, vhLayer } from "./layer.js";
import { ruleById, VhBinder } from "./services/binder.js";
import { VhConfig } from "./services/config.js";

const print = (line: string) => Effect.sync(() => console.log(line));

const commands: Record<string, CliCommand<VhServices>> = {
	list: {
		summary: "List the devices VirtualHere can currently see",
		offline: true,
		run: () =>
			Effect.gen(function* () {
				const binder = yield* VhBinder;
				const devices = yield* binder.devices;
				if (devices.length === 0) {
					yield* print(
						"no devices visible — is the couch running a VirtualHere server and sharing one?",
					);
					return;
				}
				for (const d of devices) {
					const held =
						d.inUseBy !== undefined ? `  (in use by ${d.inUseBy})` : "";
					yield* print(`${d.address.padEnd(20)} ${d.name}${held}`);
				}
			}),
	},
	status: {
		summary: "What this plugin currently holds",
		offline: true,
		run: () =>
			Effect.gen(function* () {
				const binder = yield* VhBinder;
				const held = yield* binder.held;
				if (held.length === 0) {
					yield* print("holding nothing");
					return;
				}
				for (const h of held) {
					const age = Math.round((Date.now() - h.boundAtMs) / 1000);
					yield* print(
						`${h.ruleId.padEnd(14)} ${h.address.padEnd(18)} ${h.deviceName ?? "?"} — for ${h.owner.client} via ${h.owner.trigger}, ${age}s`,
					);
				}
			}),
	},
	bind: {
		summary: "Bind a rule's device now (manual override): bind <ruleId>",
		offline: true,
		run: (args) =>
			Effect.gen(function* () {
				const id = args[0];
				if (id === undefined) return yield* print("usage: bind <ruleId>");
				const config = yield* VhConfig;
				const binder = yield* VhBinder;
				const rule = ruleById(yield* config.load, id);
				if (rule === undefined) return yield* print(`no such rule: ${id}`);
				const outcome = yield* binder.bind(rule, {
					trigger: "client",
					client: "(manual)",
				});
				yield* print(outcome.detail);
			}),
	},
	release: {
		summary: "Hand everything back to the couch now",
		offline: true,
		run: () =>
			Effect.gen(function* () {
				const binder = yield* VhBinder;
				yield* binder.releaseAll("manual release");
				yield* print("released");
			}),
	},
	doctor: {
		summary:
			"Run the precondition ladder — exits non-zero on the first failure",
		offline: true,
		run: () =>
			Effect.gen(function* () {
				const ipc = yield* VhIpc;
				const config = yield* VhConfig;
				const binder = yield* VhBinder;
				const current = yield* config.load;

				yield* print(`transport: ${ipc.kind} (${process.platform})`);

				const reply = yield* ipc
					.send("LIST")
					.pipe(
						Effect.catch((e) =>
							print(`FAIL  client unreachable — ${e.message}`).pipe(
								Effect.andThen(() => Effect.fail(e)),
							),
						),
					);
				yield* print("ok    VirtualHere client responds");

				if (listSaysNotAService(reply)) {
					yield* print(
						"warn  the client is NOT running as a service — it will die with the desktop session,",
					);
					yield* print(
						"      which shows up as random mid-session strands. Install it as a service.",
					);
				}

				const devices = yield* binder.devices;
				yield* print(`ok    ${devices.length} device(s) visible`);
				if (devices.length === 0) {
					yield* print(
						"      no server found: same-LAN servers auto-discover; otherwise add one with",
					);
					yield* print(
						"      MANUAL HUB ADD,<couch-ip>:7575 (or use EasyFind for an off-LAN couch)",
					);
				}

				const enabled = current.rules.filter((r) => r.enabled);
				if (enabled.length === 0)
					yield* print("warn  no enabled rules configured");
				for (const rule of enabled) {
					const res = resolveMatch(rule.match, devices);
					const label = `${rule.id} (${describeMatch(rule.match)})`;
					yield* print(
						res.kind === "resolved"
							? `ok    ${label} → ${res.device.name} [${res.device.address}]`
							: res.kind === "address"
								? `ok    ${label} → ${res.address} (not currently visible)`
								: res.kind === "ambiguous"
									? `FAIL  ${label} matches ${res.candidates.length} devices — narrow it`
									: `FAIL  ${label}: ${res.detail}`,
					);
				}
			}),
	},
};

await runPluginCli({
	def: {
		name: PLUGIN_NAME,
		version: pkg.version,
		layer: vhLayer,
		main: Effect.void,
	},
	commands,
});
