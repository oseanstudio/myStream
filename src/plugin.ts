// The Rockstar Games library source: the titles the Rockstar Games Launcher installed, in the host's
// library. Each one writes an uninstall entry whose command ends in `-uninstall=<title id>`; a title
// names only that id, and the host finds the launcher and the game's folder itself.
//
// Windows only: `detect` is false and `scan` is `[]` anywhere else.
import { spawnSync } from "node:child_process";
import {
	confinedJoin,
	defineLibraryPlugin,
	isDir,
	isFile,
	spawnAgainIfKilled,
} from "@punktfunk/plugin-kit/library";
import type { ProviderEntry } from "@punktfunk/plugin-kit/wire";
import { Effect, Schema } from "effect";

const WINDOWS = process.platform === "win32";

/** Nothing to configure: the launcher's uninstall entries are the only source. */
const RockstarConfig = Schema.Struct({});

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

/**
 * Every uninstall entry as UTF-8 JSON. `reg.exe` prints in the OEM code page, which garbles a
 * folder name outside ASCII; one PowerShell read is also faster than a `reg.exe` per key.
 */
const READ_SCRIPT = String.raw`
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$apps = @()
$hklm = [Microsoft.Win32.Registry]::LocalMachine
foreach ($root in 'SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall', 'SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall') {
  $r = $hklm.OpenSubKey($root)
  if (-not $r) { continue }
  foreach ($n in $r.GetSubKeyNames()) {
    $e = $r.OpenSubKey($n)
    if ($e) { $apps += @{ name = $e.GetValue('DisplayName'); uninstall = $e.GetValue('UninstallString'); dir = $e.GetValue('InstallLocation') } }
  }
}
ConvertTo-Json -InputObject $apps -Compress -Depth 2
`;

const text = (v: unknown): string | undefined =>
	typeof v === "string" && v.trim() !== "" ? v.trim() : undefined;

/** The script's JSON, or `undefined` when it is not a list. */
export const parseApps = (stdout: string): App[] | undefined => {
	let raw: unknown;
	try {
		raw = JSON.parse(stdout);
	} catch {
		return undefined;
	}
	if (!Array.isArray(raw)) return undefined;
	return raw.map((a) => {
		const r = (typeof a === "object" && a !== null ? a : {}) as Record<
			string,
			unknown
		>;
		const dir = text(r.dir)?.replace(/^"|"$/g, "");
		return {
			...(text(r.name) ? { name: text(r.name) } : {}),
			...(text(r.uninstall) ? { uninstall: text(r.uninstall) } : {}),
			...(dir ? { dir } : {}),
		};
	});
};

const readApps = (): App[] | undefined => {
	// Bun on Windows kills the first timed spawn after an idle loop; retry once rather than read
	// "no games", which would reconcile the library empty.
	const r = spawnAgainIfKilled(() =>
		spawnSync(
			"powershell.exe",
			[
				"-NoProfile",
				"-NonInteractive",
				"-EncodedCommand",
				Buffer.from(READ_SCRIPT, "utf16le").toString("base64"),
			],
			{
				encoding: "utf8",
				windowsHide: true,
				timeout: 60_000,
				maxBuffer: 16 * 1024 * 1024,
			},
		),
	);
	return r.status === 0 && typeof r.stdout === "string"
		? parseApps(r.stdout)
		: undefined;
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

/** One title per known id whose folder is still there, sorted by name. */
export const toEntries = (
	apps: readonly App[],
	dirExists: (p: string) => boolean = isDir,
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

export const plugin = defineLibraryPlugin({
	name: "rockstar",
	title: "Rockstar Games",
	configSchema: RockstarConfig,

	detect: () =>
		Effect.sync(() => WINDOWS && (readApps() ?? []).some(isLauncher)),

	scan: () =>
		Effect.gen(function* () {
			if (!WINDOWS) return [];
			const apps = readApps();
			if (apps) return toEntries(apps);
			yield* Effect.logWarning(
				"uninstall entries did not read: powershell.exe exited with an error or printed no JSON",
			);
			return [];
		}),
});
