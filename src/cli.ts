#!/usr/bin/env bun
// `punktfunk-plugin-lutris <command>` — the ops surface.
//
// The verbs come from the kit: `detect` (is Lutris installed here?), `scan [--preview]` (what WOULD
// be synced, offline), `parity --snapshot|--compare` (prove this reproduces the host's built-in
// scanner), and `uninstall` (drop the games and release the store claim). `runPluginCli` exits the
// process itself, so there is nothing to await after it.
import { plugin } from "./plugin.js";

await plugin.cli();
