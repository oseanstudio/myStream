#!/usr/bin/env bun
// Ops CLI on the kit's dispatcher — the same layer graph as the plugin entry, so every
// command sees the exact services the runner runs. where/preview work offline;
// sync/uninstall talk to the host.
import {
	type CliCommand,
	ProviderClient,
	runPluginCli,
} from "@punktfunk/plugin-kit";
import { Effect } from "effect";
import pkg from "../package.json" with { type: "json" };
import { PLUGIN_NAME, PROVIDER_ID } from "./const.js";
import { type PlayniteServices, playniteLayer } from "./layer.js";
import { PlayniteSync } from "./services/engine.js";

const print = (line: string) => Effect.sync(() => console.log(line));

const commands: Record<string, CliCommand<PlayniteServices>> = {
	where: {
		summary: "Show where the Playnite exporter's output was found",
		offline: true,
		run: () =>
			Effect.gen(function* () {
				const sync = yield* PlayniteSync;
				const loc = yield* sync.locate;
				yield* print(`Source dir:   ${loc.dir ?? "(not found)"}`);
				yield* print(`Export file:  ${loc.file ?? "(not found)"}`);
				yield* print(`Via ingest:   ${loc.viaIngest ? "yes" : "no"}`);
				if (loc.mtime !== null) {
					yield* print(`Last written: ${new Date(loc.mtime).toISOString()}`);
				}
				yield* print("Candidates probed:");
				for (const c of loc.candidates) yield* print(`  ${c}`);
				if (loc.file === null) {
					yield* print(
						"\nNo export found. Install the Punktfunk Sync extension in Playnite (see exporter/README.md),",
					);
					yield* print("or set `playniteDir` in the plugin's config.json.");
				}
			}),
	},
	preview: {
		summary: "Dry-run: show the entries a sync would reconcile",
		offline: true,
		run: () =>
			Effect.gen(function* () {
				const sync = yield* PlayniteSync;
				const { entries, report } = yield* sync.preview;
				yield* print(
					`${report.included}/${report.considered} game(s) would sync (${report.skipped.length} skipped, ${report.excluded.length} excluded by you).`,
				);
				for (const [source, n] of Object.entries(report.perSource).sort(
					(a, b) => b[1] - a[1],
				)) {
					yield* print(`  ${source}: ${n}`);
				}
				for (const e of entries.slice(0, 40)) {
					yield* print(`  ${e.title}  →  ${e.launch?.value ?? "(no launch)"}`);
				}
				if (entries.length > 40) {
					yield* print(`  … and ${entries.length - 40} more`);
				}
				for (const s of report.skipped.slice(0, 20)) {
					yield* print(`SKIP ${s.title}: ${s.reason}`);
				}
				for (const w of report.warnings) yield* print(`! ${w}`);
			}),
	},
	sync: {
		summary: "Reconcile the library provider now",
		run: () =>
			Effect.gen(function* () {
				const sync = yield* PlayniteSync;
				const outcome = yield* sync.engine.sync("manual");
				yield* print(
					outcome._tag === "AlreadyRunning"
						? "a sync is already running"
						: `${outcome._tag}: ${outcome.report.included} entries`,
				);
			}),
	},
	uninstall: {
		summary: "Remove every playnite entry from the host library",
		run: () =>
			Effect.gen(function* () {
				const provider = yield* ProviderClient;
				yield* provider.remove(PROVIDER_ID);
				yield* print("provider entries removed");
			}),
	},
};

await runPluginCli({
	def: {
		name: PLUGIN_NAME,
		version: pkg.version,
		layer: playniteLayer,
		main: Effect.void,
	},
	commands,
});
