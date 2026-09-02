#!/usr/bin/env bun
// `punktfunk-plugin-ubisoft <command>` — the ops surface.
//
// The verbs come from the kit: `detect` (is Ubisoft Connect installed here?), `scan [--preview]`
// (what WOULD be synced, offline), `parity` (no baseline for this store — the host never had a
// built-in Ubisoft scanner), and `uninstall` (drop the games and release the store claim).
// `runPluginCli` exits the process itself, so there is nothing to await after it.
import { plugin } from "./plugin.js";

await plugin.cli();
