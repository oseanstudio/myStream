// One-shot legacy-state migration (pre-0.2.1 → plugin-state), OUT of the hot load path.
// Copy (not move): the old dir may be unwritable, and leaving it is harmless. Guarded —
// only fills files the new dir does not already have — and best-effort.
import * as fs from "node:fs";
import * as path from "node:path";
import { pluginStateDir } from "@punktfunk/plugin-kit";
import { Effect } from "effect";

export const migrateLegacyState = (name: string): Effect.Effect<void> =>
	Effect.sync(() => {
		const dir = pluginStateDir(name);
		// <config_dir>/plugin-state/<name> → <config_dir>/<name> was the pre-0.2.1 home.
		const legacy = path.join(path.dirname(path.dirname(dir)), name);
		try {
			fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
			for (const file of ["config.json", "cache.json"]) {
				const dst = path.join(dir, file);
				const src = path.join(legacy, file);
				if (!fs.existsSync(dst) && fs.existsSync(src)) {
					fs.copyFileSync(src, dst);
				}
			}
		} catch {
			// best-effort — a failed copy just means the plugin starts from defaults
		}
	});
