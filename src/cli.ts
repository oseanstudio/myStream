#!/usr/bin/env bun
// `punktfunk-plugin-libretro lookup <library id>` prints what libretro has for one game;
// `uninstall` removes everything this source filled.
import { plugin } from "./plugin.js";

await plugin.cli();
