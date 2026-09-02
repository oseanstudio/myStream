#!/usr/bin/env bun
// `punktfunk-plugin-amazon <command>` — the ops surface. The verbs come from the kit: `detect`
// (is Amazon Games installed here?), `scan [--preview]` (what WOULD be synced, offline) and
// `uninstall` (drop the games and release the store claim). `runPluginCli` exits the process.
import { plugin } from "./plugin.js";

await plugin.cli();
