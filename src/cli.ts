#!/usr/bin/env bun
// `punktfunk-plugin-bottles <command>` — the ops surface. The verbs come from the kit: `detect`,
// `scan [--preview]` (offline), `parity` (no baseline here: the host never scanned Bottles
// itself) and `uninstall` (drop the programs, release the store claim). `runPluginCli` exits
// the process itself, so there is nothing to await after it.
import { plugin } from "./plugin.js";

await plugin.cli();
