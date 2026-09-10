// The Ubisoft Connect library source: your installed Ubisoft games, in the host's library.
// Connect registers each install as a numeric subkey of `SOFTWARE\Ubisoft\Launcher\Installs`:
// machine-wide under HKLM `WOW6432Node`, per-user in the user's own hive. Launching goes through
// `uplay://launch/<id>/0`, so Connect owns the process and `detect.install_dir` shows the exit.
//
// Windows only: no Linux client exists (Heroic and Lutris cover it there), and `reg.exe` never
// runs elsewhere, so `detect` is false and `scan` is `[]` with no platform branch.
import { spawnSync } from "node:child_process";
import * as path from "node:path";
import {
	defineLibraryPlugin,
	isDir,
	parseRegQuery,
	parseRegSubKeys,
	type RegValue,
} from "@punktfunk/plugin-kit/library";
import type { ProviderEntry } from "@punktfunk/plugin-kit/wire";
import { Effect, Schema } from "effect";

const INSTALLS = "SOFTWARE\\Ubisoft\\Launcher\\Installs";
/** 32-bit Ubisoft Connect writes under `WOW6432Node`; a 64-bit reader takes the explicit path. */
const HKLM_LAUNCHER =
	"HKEY_LOCAL_MACHINE\\SOFTWARE\\WOW6432Node\\Ubisoft\\Launcher";
const HKLM_INSTALLS = `${HKLM_LAUNCHER}\\Installs`;
const UNINSTALL_KEY =
	"HKEY_LOCAL_MACHINE\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall";

/** Nothing to configure: the registry is the only source, and its location never changes. */
const UbisoftConfig = Schema.Struct({});

/** An entry whose install dir is known — `scan` checks it exists before publishing. */
export type UbisoftEntry = ProviderEntry & {
	readonly detect: { readonly install_dir: string };
};

/** Digits only — the host refuses anything else as a `uplay` launch value. */
export const validGameId = (id: string): boolean => /^\d+$/.test(id);

/**
 * Is this `HKEY_USERS` subkey a signed-in user's own hive? Service accounts (`S-1-5-18`…),
 * `.DEFAULT` and the `<SID>_Classes` twins never hold a Ubisoft install.
 */
export const userSid = (name: string): boolean =>
	/^S-1-5-21(-\d+)+$/.test(name);

/**
 * `InstallDir` as Ubisoft writes it (`D:/Games/Far Cry 6/`) into the shape the host compares
 * process paths against: backslashes, no trailing separator. A drive root keeps its separator —
 * `D:` alone would be drive-relative. Empty in, `undefined` out.
 */
export const normalizeInstallDir = (raw: string): string | undefined => {
	const trimmed = raw.trim();
	if (!trimmed) return undefined;
	const p = path.win32.normalize(trimmed);
	return p.length > 3 && p.endsWith("\\") ? p.slice(0, -1) : p;
};

/** The uninstall entry's `DisplayName`, else the install dir's leaf folder, else the bare id. */
export const titleFor = (
	id: string,
	installDir: string,
	displayName?: string,
): string =>
	displayName?.trim() || path.win32.basename(installDir).trim() || id;

const value = (
	values: ReadonlyArray<RegValue>,
	name: string,
): string | undefined =>
	values.find((v) => v.name.toLowerCase() === name.toLowerCase())?.data;

/**
 * One entry from what the registry says about `id`: the `Installs\<id>` values and the matching
 * `Uplay Install <id>` uninstall entry's values (empty when Ubisoft wrote none). `undefined` for a
 * non-numeric id or a missing `InstallDir` — a record carrying only `InstallState` is a residual,
 * not an install. Pure — whether the dir exists is `scan`'s check.
 */
export const toEntry = (
	id: string,
	install: ReadonlyArray<RegValue>,
	uninstall: ReadonlyArray<RegValue>,
): UbisoftEntry | undefined => {
	if (!validGameId(id)) return undefined;
	const dir = normalizeInstallDir(value(install, "InstallDir") ?? "");
	if (!dir) return undefined;
	return {
		external_id: id,
		title: titleFor(id, dir, value(uninstall, "DisplayName")),
		// The host composes the `uplay://launch/<id>/0` URI itself; the value stays the bare id.
		launch: { kind: "uplay", value: id },
		detect: { install_dir: dir },
		platform: "PC",
	};
};

/** First record per id wins: the roots are walked most authoritative first. */
export const dedupeById = (
	entries: ReadonlyArray<UbisoftEntry>,
): UbisoftEntry[] => {
	const seen = new Set<string>();
	return entries.filter((e) => {
		if (seen.has(e.external_id)) return false;
		seen.add(e.external_id);
		return true;
	});
};

/**
 * `reg.exe query <key>` stdout, or `undefined` off Windows and for a key the caller cannot read.
 * The kit's reader is HKLM-only by design; the user hives need the same spawn with full hive
 * names, which is what `parseRegSubKeys` matches output rows against.
 */
const reg = (key: string): string | undefined => {
	if (process.platform !== "win32") return undefined;
	const r = spawnSync("reg.exe", ["query", key], {
		encoding: "utf8",
		windowsHide: true,
		timeout: 10_000,
		maxBuffer: 4 * 1024 * 1024,
	});
	return r.status === 0 && typeof r.stdout === "string" ? r.stdout : undefined;
};
const subKeys = (key: string): string[] => parseRegSubKeys(reg(key) ?? "", key);
const values = (key: string): RegValue[] => parseRegQuery(reg(key) ?? "");

/**
 * Every `Installs` key that can hold a record, machine hive first. `HKEY_CURRENT_USER` is the
 * operator's hive only when the CLI runs as the operator; under the runner's LocalService it is
 * an empty service hive, and the signed-in user's records are reached through `HKEY_USERS\<SID>`
 * once that key is granted to LocalService (README).
 */
const installRoots = (): string[] => [
	HKLM_INSTALLS,
	`HKEY_CURRENT_USER\\${INSTALLS}`,
	...subKeys("HKEY_USERS")
		.filter(userSid)
		.map((sid) => `HKEY_USERS\\${sid}\\${INSTALLS}`),
];

/** Every install any hive lists whose directory still exists, one entry per game id. */
const installed = (): UbisoftEntry[] =>
	dedupeById(
		installRoots().flatMap((root) =>
			subKeys(root)
				.filter(validGameId)
				.flatMap((id) => {
					const entry = toEntry(
						id,
						values(`${root}\\${id}`),
						values(`${UNINSTALL_KEY}\\Uplay Install ${id}`),
					);
					return entry && isDir(entry.detect.install_dir) ? [entry] : [];
				}),
		),
	);

export const plugin = defineLibraryPlugin({
	// One string: plugin id, provider id and store claim, matching the package and repo names.
	name: "ubisoft",
	title: "Ubisoft Connect",
	configSchema: UbisoftConfig,

	// The client key alone counts: a fresh Connect install with no games is present, not absent.
	detect: () =>
		Effect.sync(
			() =>
				value(values(HKLM_LAUNCHER), "InstallDir") !== undefined ||
				installRoots().some((root) => subKeys(root).length > 0),
		),

	scan: () => Effect.sync(installed),

	// No art: Ubisoft Connect exposes none locally, and a scan makes no network calls.

	// Installs and removals happen in the registry, which no filesystem watch sees; the kit's poll
	// covers those. Watching the install dirs makes an update or a manual delete land promptly.
	watchDirs: () => installed().map((e) => e.detect.install_dir),
});
