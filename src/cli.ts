#!/usr/bin/env bun
// `punktfunk-plugin-steamgriddb lookup <library id>` prints what SteamGridDB has for one game;
// `uninstall` removes everything this source filled.
import { plugin } from "./plugin.js";

await plugin.cli();
