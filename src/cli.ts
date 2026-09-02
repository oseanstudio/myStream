#!/usr/bin/env bun
// `punktfunk-plugin-battlenet <command>` — the ops surface. The verbs come from the kit:
// `detect`, `scan [--preview]` (offline), `parity` (no baseline here: the host never had a
// built-in Battle.net scanner) and `uninstall`. `runPluginCli` exits the process itself, so
// there is nothing to await after it.
import { plugin } from "./plugin.js";

await plugin.cli();
