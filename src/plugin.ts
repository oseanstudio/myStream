// The Rockstar Games library source: the titles the Rockstar Games Launcher installed, in the host's
// library. Each one writes an uninstall entry whose command ends in `-uninstall=<title id>`; a title
// names only that id, and the host finds the launcher and the game's folder itself.
//
// Windows only: `detect` is false and `scan` is `[]` anywhere else.

import {
	confinedJoin,
	defineLibraryPlugin,
	dirAccess,
	isFile,
} from "@punktfunk/plugin-kit/library";
import type { ProviderEntry } from "@punktfunk/plugin-kit/wire";
import { Effect, Schema } from "effect";
import {
	available,
	HKEY_LOCAL_MACHINE,
	stringValue,
	subKeys,
	withKey,
} from "./registry.js";

const WINDOWS = process.platform === "win32";

/** Nothing to configure: the launcher's uninstall entries are the only source. */
const RockstarConfig = Schema.Struct({
	/** Publish a tile that opens the Rockstar Games Launcher itself (design D4). On by default, as every tile. */
	launcher: Schema.Boolean.annotate({
		title: "Show a Rockstar Games Launcher tile",
		description: "Add a tile that opens the Rockstar Games Launcher itself.",
		default: true,
	}).pipe(
		Schema.withDecodingDefaultKey(Effect.succeed(true), {
			encodingStrategy: "omit",
		}),
	),
});

/**
 * Names and exes by title id, from Playnite's Rockstar library. Only these are listed, as in
 * Playnite: an id outside the table could name the launcher's own parts.
 */
export const KNOWN: Readonly<Record<string, { name: string; exe: string }>> = {
	gta5: { name: "Grand Theft Auto V", exe: "PlayGTAV.exe" },
	gta5_gen9: {
		name: "Grand Theft Auto V Enhanced",
		exe: "GTA5_Enhanced_BE.exe",
	},
	rdr: { name: "Red Dead Redemption", exe: "RDR.exe" },
	rdr2: { name: "Red Dead Redemption 2", exe: "RDR2.exe" },
	lanoire: { name: "L.A. Noire", exe: "LANoire.exe" },
	lanoirevr: {
		name: "L.A. Noire: The VR Case Files",
		exe: "LANoireVR.exe",
	},
	mp3: { name: "Max Payne 3", exe: "MaxPayne3.exe" },
	gtasa: { name: "Grand Theft Auto: San Andreas", exe: "gta_sa.exe" },
	gta3: { name: "Grand Theft Auto III", exe: "gta3.exe" },
	gtavc: { name: "Grand Theft Auto: Vice City", exe: "gta-vc.exe" },
	bully: { name: "Bully: Scholarship Edition", exe: "Bully.exe" },
	gta4: { name: "Grand Theft Auto IV", exe: "GTAIV.exe" },
	gta3unreal: {
		name: "Grand Theft Auto III – The Definitive Edition",
		exe: "Gameface\\Binaries\\Win64\\LibertyCity.exe",
	},
	gtavcunreal: {
		name: "Grand Theft Auto: Vice City – The Definitive Edition",
		exe: "Gameface\\Binaries\\Win64\\ViceCity.exe",
	},
	gtasaunreal: {
		name: "Grand Theft Auto: San Andreas – The Definitive Edition",
		exe: "Gameface\\Binaries\\Win64\\SanAndreas.exe",
	},
};

/** One HKLM uninstall entry. */
export interface App {
	readonly name?: string;
	readonly uninstall?: string;
	readonly dir?: string;
}

const text = (v: unknown): string | undefined =>
	typeof v === "string" && v.trim() !== "" ? v.trim() : undefined;

/** One uninstall entry's three values, trimmed; a folder loses its surrounding quotes. */
export const toApp = (name?: string, uninstall?: string, dir?: string): App => {
	const folder = text(dir)?.replace(/^"|"$/g, "");
	return {
		...(text(name) ? { name: text(name) } : {}),
		...(text(uninstall) ? { uninstall: text(uninstall) } : {}),
		...(folder ? { dir: folder } : {}),
	};
};

/** Both views of the uninstall list; a 32-bit installer writes under `WOW6432Node`. */
const UNINSTALL_KEYS = [
	"SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall",
	"SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall",
];

/** Every uninstall entry; `undefined` only when the registry cannot be read at all. */
const readApps = (): App[] | undefined => {
	if (!available()) return undefined;
	return UNINSTALL_KEYS.flatMap((root) => {
		const read = withKey(HKEY_LOCAL_MACHINE, root, (k) =>
			subKeys(k).map((n) =>
				toApp(
					stringValue(k, n, "DisplayName"),
					stringValue(k, n, "UninstallString"),
					stringValue(k, n, "InstallLocation"),
				),
			),
		);
		return "value" in read ? read.value : [];
	});
};

/** The host's rule: `…\Launcher.exe" … -uninstall=<id>` or `uninstall.exe`, id of `[A-Za-z0-9_]`. */
export const titleId = (uninstall: string): string | undefined => {
	const m = /(?:launcher|uninstall)\.exe.*uninstall=\s*"?([^"\s]*)"?\s*$/i.exec(
		uninstall,
	);
	const id = m?.[1];
	return id && /^[A-Za-z0-9_]{1,32}$/.test(id) ? id : undefined;
};

export const isLauncher = (app: App): boolean =>
	app.name === "Rockstar Games Launcher";

/**
 * One title per known id whose folder is still there, sorted by name. A folder this sandbox may
 * not read is still there: the host launches the title and watches its folder itself.
 */
export const toEntries = (
	apps: readonly App[],
	dirExists: (p: string) => boolean = (p) => dirAccess(p) !== "missing",
): ProviderEntry[] => {
	const byId = new Map<string, ProviderEntry>();
	for (const app of apps) {
		const id = app.uninstall ? titleId(app.uninstall) : undefined;
		if (!id || isLauncher(app) || byId.has(id)) continue;
		// A folder that is gone means the title was removed outside the launcher; its tile would
		// only fail to start.
		if (!app.dir || !dirExists(app.dir)) continue;
		const known = KNOWN[id.toLowerCase()];
		if (!known) continue;
		const exe = confinedJoin(app.dir, known.exe);
		byId.set(id, {
			external_id: id,
			title: known.name,
			launch: { kind: "rockstar", value: id },
			detect: {
				install_dir: app.dir,
				...(exe && isFile(exe) ? { exe } : {}),
			},
			platform: "PC",
		});
	}
	return [...byId.values()].sort((a, b) => a.title.localeCompare(b.title));
};

/** The tile that opens the Rockstar Games Launcher itself (design D4), unless `launcher` is switched off. */
export const launcherEntries = (cfg: {
	launcher?: boolean;
}): ProviderEntry[] =>
	cfg.launcher !== false
		? [
				{
					// A `:` keeps it apart from every game id this source publishes.
					external_id: "launcher:rockstar",
					title: "Rockstar Games Launcher",
					role: "launcher",
					icon: "rockstar",
					launch: { kind: "launcher_ui", value: "rockstar" },
					platform: "PC",
				},
			]
		: [];

export const plugin = defineLibraryPlugin({
	name: "rockstar",
	title: "Rockstar Games",
	configSchema: RockstarConfig,
	launchers: launcherEntries,

	detect: () =>
		Effect.sync(() => WINDOWS && (readApps() ?? []).some(isLauncher)),

	scan: () =>
		Effect.gen(function* () {
			if (!WINDOWS) return [];
			const apps = readApps();
			if (apps) return toEntries(apps);
			yield* Effect.logWarning(
				"uninstall entries did not read: advapi32 did not load",
			);
			return [];
		}),
});
