// Config/cache persistence (design §9): the plugin owns two files under `<config_dir>/rom-manager/`,
// created 0700. `config.json` is operator-editable and atomically rewritten (temp + rename); the
// plugin refuses a group/world-writable `config.json` (design §10.3 - the same sshd rule the runner
// and hooks enforce, since the UI can rewrite launch templates => config = host-user code). `cache.json`
// is disposable derived state.

import * as fs from "node:fs";
import * as path from "node:path";
import { type Config, type RawConfig, resolveConfig } from "./config.js";
import type { DetectedEmulator } from "./emulators.js";
import { cachePath, configPath, legacyPluginDir, pluginDir } from "./paths.js";
import type { Artwork } from "./wire.js";

/** One cached art verdict: the resolved artwork (or `null` = nothing found), tagged with the provider
 *  and its matcher version so a provider switch or an algorithm bump re-resolves (design §7). */
export interface ArtVerdict {
	art: Artwork | null;
	/** The provider that produced this verdict (`steamgriddb` | `libretro`). */
	provider: string;
	/** The provider's matcher version at resolve time. */
	matcher: number;
}

export interface Cache {
	/** Art verdicts keyed by `external_id` (provider-agnostic, stable across rescans). */
	art: Record<string, ArtVerdict>;
	/** Last emulator detection result (re-probed on demand). */
	detect?: { at: number; os: string; emulators: DetectedEmulator[] };
	/** Fingerprint + count of the last reconcile - lets a rescan skip an unchanged PUT (design §8). */
	lastSync?: { fingerprint: string; count: number; at: number };
}

export const emptyCache = (): Cache => ({ art: {} });

/** Create the plugin dir 0700 if absent (idempotent), migrating pre-0.2.1 state on first run. */
const ensureDir = (): void => {
	fs.mkdirSync(pluginDir(), { recursive: true, mode: 0o700 });
	migrateLegacyState();
};

/**
 * One-time move from the pre-0.2.1 location (`<config_dir>/rom-manager`) to the runner-writable
 * `<config_dir>/plugin-state/rom-manager`. The old path sat directly under the config dir, which
 * the de-privileged Windows runner (LocalService) can read but not write. Copy (not move): the old
 * dir may be unwritable, and leaving it is harmless. Guarded — only fills a file the new dir does
 * not already have — and best-effort: a failed copy just means the plugin starts from defaults.
 */
const migrateLegacyState = (): void => {
	const legacy = legacyPluginDir();
	for (const name of ["config.json", "cache.json"]) {
		const dst = path.join(pluginDir(), name);
		const src = path.join(legacy, name);
		try {
			if (!fs.existsSync(dst) && fs.existsSync(src)) fs.copyFileSync(src, dst);
		} catch {
			// best-effort
		}
	}
};

/** Refuse a group/world-writable config file (POSIX only; Windows config dir is DACL'd). */
const assertNotWorldWritable = (file: string): void => {
	if (process.platform === "win32") return;
	let mode: number;
	try {
		mode = fs.statSync(file).mode;
	} catch {
		return; // absent - nothing to guard
	}
	if ((mode & 0o022) !== 0) {
		throw new Error(
			`refusing ${file}: it is group/world-writable (chmod go-w it first) - this file controls commands run as the host user`,
		);
	}
};

/** Atomic write: temp file in the same dir, then rename. */
const atomicWrite = (file: string, data: string): void => {
	ensureDir();
	const tmp = `${file}.tmp-${process.pid}-${Date.now()}`;
	fs.writeFileSync(tmp, data, { mode: 0o600 });
	fs.renameSync(tmp, file);
};

/** Load the authored config (defaults filled). A missing file yields the empty config. */
export const loadConfig = (): Config => {
	// Migrate the pre-0.2.1 location before the first read, or an existing operator config would
	// look absent and silently reset to defaults. Best-effort — never block a load.
	try {
		ensureDir();
	} catch {
		// ignore — fall through to the read below
	}
	const file = configPath();
	let raw = "";
	try {
		raw = fs.readFileSync(file, "utf8");
	} catch {
		return resolveConfig({});
	}
	assertNotWorldWritable(file);
	const parsed = JSON.parse(raw) as RawConfig;
	return resolveConfig(parsed);
};

/** Persist a config (atomic). The engine round-trips the *resolved* shape; defaults are re-elided on load. */
export const saveConfig = (config: Config): void => {
	atomicWrite(configPath(), `${JSON.stringify(config, null, 2)}\n`);
};

/** Save the raw (operator-authored) config verbatim - the shape the UI edits. */
export const saveRawConfig = (raw: RawConfig): void => {
	atomicWrite(configPath(), `${JSON.stringify(raw, null, 2)}\n`);
};

export const loadCache = (): Cache => {
	try {
		ensureDir(); // migrate pre-0.2.1 cache before the read (best-effort)
	} catch {
		// ignore
	}
	try {
		const parsed = JSON.parse(fs.readFileSync(cachePath(), "utf8")) as Cache;
		return { ...parsed, art: parsed.art ?? {} };
	} catch {
		return emptyCache();
	}
};

export const saveCache = (cache: Cache): void => {
	atomicWrite(cachePath(), JSON.stringify(cache));
};

/** Absolute paths, exported for the UI/CLI status view. */
export const statePaths = () => ({
	dir: pluginDir(),
	config: configPath(),
	cache: cachePath(),
	relConfig: path.basename(configPath()),
});
