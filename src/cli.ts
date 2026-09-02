#!/usr/bin/env bun
// `punktfunk-plugin-ubisoft <command>` — the ops surface. The verbs come from the kit: `detect`,
// `scan [--preview]` (offline), `parity` (no baseline here: the host never had a built-in Ubisoft
// scanner) and `uninstall`. `runPluginCli` exits the process itself, so nothing follows the await.
import { plugin } from "./plugin.js";

await plugin.cli();
