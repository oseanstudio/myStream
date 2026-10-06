// One-shot legacy-state migration (pre-0.2.1 → plugin-state), OUT of the hot load path.
// Copy (not move): the old dir may be unwritable, and leaving it is harmless. Guarded —
// only fills files the new dir does not already have — and best-effort.
import * as fs from "node:fs";
import * as path from "node:path";
import { pluginStateDir } from "@punktfunk/plugin-kit";
import { Effect } from "effect";
import { MIGRATED_IDS } from "./domain/registry.js";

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

const renamed = (id: unknown) =>
	typeof id === "string" ? (MIGRATED_IDS[id] ?? id) : id;

/**
 * The config as hermir's ids spell platforms, once: `gamecube` → `ngc`, `ps1` → `psx`, … in the
 * folders, the per-system emulator choices and the operator's own platforms. `closeOnEnd`, which
 * no plugin can honour, goes. A per-game choice is keyed by the title's id, which keeps its old
 * spelling, and stays as it is. Pure: returns the input when there is nothing to change.
 */
export const migrateIds = (raw: unknown): unknown => {
	if (!raw || typeof raw !== "object") return raw;
	const c = raw as Record<string, unknown>;
	const out: Record<string, unknown> = { ...c };
	if (Array.isArray(c.roots)) {
		out.roots = c.roots.map((r) =>
			r && typeof r === "object" && "platform" in r
				? { ...r, platform: renamed((r as { platform: unknown }).platform) }
				: r,
		);
	}
	if (c.platformLaunch && typeof c.platformLaunch === "object") {
		out.platformLaunch = Object.fromEntries(
			Object.entries(c.platformLaunch).map(([k, v]) => [renamed(k), v]),
		);
	}
	if (Array.isArray(c.platforms)) {
		out.platforms = c.platforms.map((p) =>
			p && typeof p === "object"
				? { ...p, id: renamed((p as { id: unknown }).id) }
				: p,
		);
	}
	if (c.sync && typeof c.sync === "object" && "closeOnEnd" in c.sync) {
		const { closeOnEnd: _gone, ...sync } = c.sync as Record<string, unknown>;
		out.sync = sync;
	}
	return JSON.stringify(out) === JSON.stringify(c) ? raw : out;
};

/** Rewrites `config.json` in hermir's ids, when it still has old ones. Best-effort. */
export const migrateConfigIds = (name: string): Effect.Effect<void> =>
	Effect.sync(() => {
		const file = path.join(pluginStateDir(name), "config.json");
		try {
			const raw = JSON.parse(fs.readFileSync(file, "utf8"));
			const next = migrateIds(raw);
			if (next === raw) return;
			fs.writeFileSync(`${file}.tmp`, `${JSON.stringify(next, null, "\t")}\n`, {
				mode: 0o600,
			});
			fs.renameSync(`${file}.tmp`, file);
		} catch {
			// No file, or one the config service will refuse with its own sentence.
		}
	});
