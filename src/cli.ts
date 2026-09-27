#!/usr/bin/env bun
// `punktfunk-plugin-igdb lookup <library id>` prints what IGDB has for one game;
// `uninstall` removes everything this source filled.
import { plugin } from "./plugin.js";

await plugin.cli();
