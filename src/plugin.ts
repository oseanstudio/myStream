// The Ubisoft Connect library source: your installed Ubisoft games, in the host's library.
//
// Ubisoft Connect registers every install under HKLM `WOW6432Node\Ubisoft\Launcher\Installs`, one
// subkey per numeric game id. The host launches through `uplay://launch/<id>/0`, so Connect owns
// the game process and `detect.install_dir` is what lets the host see the game exit.
//
// Windows only. There is no Linux client (Heroic and Lutris cover it there), and the kit's registry
// helpers answer empty off Windows, so `detect` is false and `scan` is `[]` with no platform branch.
import * as path from "node:path";
import {
	defineLibraryPlugin,
	isDir,
	type RegValue,
	regQueryValue,
	regQueryValues,
	regSubKeys,
} from "@punktfunk/plugin-kit/library";
import type { ProviderEntry } from "@punktfunk/plugin-kit/wire";
import { Effect, Schema } from "effect";

/** 32-bit Ubisoft Connect writes under `WOW6432Node`; a 64-bit reader takes the explicit path. */
const LAUNCHER_KEY = "HKLM\\SOFTWARE\\WOW6432Node\\Ubisoft\\Launcher";
const INSTALLS_KEY = `${LAUNCHER_KEY}\\Installs`;
const UNINSTALL_KEY =
	"HKLM\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall";

/** Nothing to configure: the registry is the only source, and its location never changes. */
const UbisoftConfig = Schema.Struct({});

/** An entry whose install dir is known — `scan` checks it exists before publishing. */
export type UbisoftEntry = ProviderEntry & {
	readonly detect: { readonly install_dir: string };
};

/** Digits only — the host refuses anything else as a `uplay` launch value. */
export const validGameId = (id: string): boolean => /^\d+$/.test(id);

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
 * non-numeric id or a missing `InstallDir`. Pure — whether the dir exists is `scan`'s check.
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

/** Every install the registry lists whose directory still exists. */
const installed = (): UbisoftEntry[] =>
	regSubKeys(INSTALLS_KEY).flatMap((id) => {
		const entry = toEntry(
			id,
			regQueryValues(`${INSTALLS_KEY}\\${id}`),
			regQueryValues(`${UNINSTALL_KEY}\\Uplay Install ${id}`),
		);
		return entry && isDir(entry.detect.install_dir) ? [entry] : [];
	});

export const plugin = defineLibraryPlugin({
	// One string: plugin id, provider id and store claim, matching the package and repo names.
	name: "ubisoft",
	configSchema: UbisoftConfig,

	// The client key alone counts: a fresh Connect install with no games is present, not absent.
	detect: () =>
		Effect.sync(
			() =>
				regQueryValue(LAUNCHER_KEY, "InstallDir") !== undefined ||
				regSubKeys(INSTALLS_KEY).length > 0,
		),

	scan: () => Effect.sync(installed),

	// No art: Ubisoft Connect exposes none locally, and a scan makes no network calls.

	// Installs and removals happen in the registry, which no filesystem watch sees; the kit's poll
	// covers those. Watching the install dirs makes an update or a manual delete land promptly.
	watchDirs: () => installed().map((e) => e.detect.install_dir),
});
