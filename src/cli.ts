#!/usr/bin/env bun
// `punktfunk-plugin-steam <command>` — the ops surface.
//
// The verbs come from the kit: `detect` (is Steam installed here?), `scan [--preview]` (what WOULD
// be synced, offline), `parity --snapshot|--compare` (prove this reproduces the host's built-in
// scanner), and `uninstall` (drop the games and release the store claim). `runPluginCli` exits the
// process itself, so there is nothing to await after it.
//
// `parity` matters more here than for any other library plugin: this replaces the scanner that
// produced the `steam:<appid>` ids the GameStream app list and every client's art cache are keyed
// by, so a drift of even one id is a visible regression.
import { plugin } from "./plugin.js";

await plugin.cli();
