#!/usr/bin/env bun
// `punktfunk-plugin-itch <command>` — the ops surface.
//
// The verbs come from the kit: `detect` (is a readable butler.db here?), `scan [--preview]` (what
// WOULD be synced, offline), and `uninstall` (drop the games and release the store claim).
// `runPluginCli` exits the process itself, so there is nothing to await after it.
import { plugin } from "./plugin.js";

await plugin.cli();
