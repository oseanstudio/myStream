#!/usr/bin/env bun
// `punktfunk-plugin-windows-games <command>` — the ops surface. The verbs come from the kit: `detect`,
// `scan [--preview]` (what WOULD be synced, offline), `parity`, and `uninstall` (drop the games
// and release the store claim). `runPluginCli` exits the process itself.
import { plugin } from "./plugin.js";

await plugin.cli();
