// The Windows games library source: every game Windows itself recognised — Game Bar's list in each
// signed-in user's `System\GameConfigStore` — minus the installs a launcher plugin already covers.
// It is the catch-all for titles no store lists: a standalone installer, a portable folder, a
// DRM-free download. An entry names the game's exe; the host re-reads the same list before it
// runs it, so nothing else can be launched through this source.
//
// Windows only: `detect` is false and `scan` is `[]` anywhere else.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import * as path from "node:path";
import {
	defineLibraryPlugin,
	fileAccess,
	listDir,
	spawnAgainIfKilled,
} from "@punktfunk/plugin-kit/library";
import type { ProviderEntry } from "@punktfunk/plugin-kit/wire";
import { Effect, Schema } from "effect";

const win = path.win32;

/** Nothing to configure: Game Bar's list is the only source. */
const WindowsGamesConfig = Schema.Struct({});

/** One HKLM Uninstall entry: where its title and publisher come from. */
export interface App {
	readonly name: string | undefined;
	readonly publisher: string | undefined;
	readonly dir: string | undefined;
	readonly icon: string | undefined;
}

/** What one registry read returns. `denied` names the users whose hive the runner may not open. */
export interface Dump {
	readonly exes: readonly string[];
	readonly denied: readonly string[];
	readonly apps: readonly App[];
}

/**
 * Everything the scan needs, as UTF-8 JSON. `reg.exe` prints in the OEM code page, which garbles
 * a path like `C:\Users\Jürgen\…` past matching the one the host reads.
 */
const READ_SCRIPT = String.raw`
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$exes = @(); $denied = @(); $apps = @()
$hku = [Microsoft.Win32.Registry]::Users
foreach ($sid in ($hku.GetSubKeyNames() -match '^S-1-5-21-[0-9-]+$')) {
  try { $k = $hku.OpenSubKey("$sid\System\GameConfigStore\Children") } catch {
    try { $denied += (New-Object Security.Principal.SecurityIdentifier $sid).Translate([Security.Principal.NTAccount]).Value } catch { $denied += $sid }
    continue
  }
  if (-not $k) { continue }
  foreach ($n in $k.GetSubKeyNames()) {
    $c = $k.OpenSubKey($n)
    if ($c) { $v = $c.GetValue('MatchedExeFullPath'); if ($v) { $exes += [string]$v } }
  }
}
$hklm = [Microsoft.Win32.Registry]::LocalMachine
foreach ($root in 'SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall', 'SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall') {
  $r = $hklm.OpenSubKey($root)
  if (-not $r) { continue }
  foreach ($n in $r.GetSubKeyNames()) {
    $e = $r.OpenSubKey($n)
    if ($e) { $apps += @{ name = $e.GetValue('DisplayName'); publisher = $e.GetValue('Publisher'); dir = $e.GetValue('InstallLocation'); icon = $e.GetValue('DisplayIcon') } }
  }
}
@{ exes = $exes; denied = $denied; apps = $apps } | ConvertTo-Json -Compress -Depth 3
`;

const text = (v: unknown): string | undefined =>
	typeof v === "string" && v.trim() !== "" ? v.trim() : undefined;
const strings = (v: unknown): string[] =>
	Array.isArray(v) ? v.flatMap((s) => text(s) ?? []) : [];

/** The script's JSON, or `undefined` when it is not the shape the script prints. */
export const parseDump = (stdout: string): Dump | undefined => {
	let raw: unknown;
	try {
		raw = JSON.parse(stdout);
	} catch {
		return undefined;
	}
	if (typeof raw !== "object" || raw === null) return undefined;
	const o = raw as Record<string, unknown>;
	const apps = Array.isArray(o.apps) ? o.apps : [];
	return {
		exes: strings(o.exes),
		denied: strings(o.denied),
		apps: apps.map((a) => {
			const r = (typeof a === "object" && a !== null ? a : {}) as Record<
				string,
				unknown
			>;
			return {
				name: text(r.name),
				publisher: text(r.publisher),
				dir: text(r.dir),
				icon: text(r.icon),
			};
		}),
	};
};

export const readDump = (): Dump | undefined => {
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
		? parseDump(r.stdout)
		: undefined;
};

/** The host's own check: a drive-rooted `.exe` with no quote or control character. */
export const validExe = (exe: string): boolean =>
	exe.length <= 1024 && /^[A-Za-z]:\\[^"\p{Cc}]*\.exe$/iu.test(exe);

/** Runtimes Game Bar flags when a game runs inside one; started bare, they show nothing. */
const RUNTIMES = new Set(["java.exe", "javaw.exe"]);

/**
 * Folders only a launcher's library uses: Steam, Microsoft Store, Epic, GOG, Ubisoft, Amazon, itch,
 * EA and Rockstar.
 */
const LAUNCHER_DIRS = new Set([
	"steamapps",
	"windowsapps",
	"modifiablewindowsapps",
	"xboxgames",
	"epic games",
	"gog galaxy",
	"gog games",
	"ubisoft",
	"amazon games",
	"itch",
	"ea games",
	"rockstar games",
]);

/** What a launcher leaves in an install root: Epic, Battle.net, itch, Amazon Games, GOG, EA. */
const LAUNCHER_MARKER =
	/^(?:\.egstore|\.build\.info|\.itch|fuel\.json|goggame-\d+\.info|__installer)$/i;

/**
 * Is `exe` in a launcher's install? That title reaches the library through the launcher's own
 * plugin, with the id, art and launch that plugin gives it. The drive root is never listed.
 */
export const launcherOwned = (
	exe: string,
	list: (dir: string) => string[] = listDir,
): boolean => {
	if (
		win
			.normalize(exe)
			.toLowerCase()
			.split("\\")
			.some((p) => LAUNCHER_DIRS.has(p))
	) {
		return true;
	}
	for (
		let dir = win.dirname(exe);
		win.dirname(dir) !== dir;
		dir = win.dirname(dir)
	) {
		if (list(dir).some((n) => LAUNCHER_MARKER.test(n))) return true;
	}
	return false;
};

/** Build-output folders an exe sits in below the folder named after the game. */
const BUILD_DIRS = new Set([
	"bin",
	"bin32",
	"bin64",
	"binaries",
	"game",
	"release",
	"retail",
	"shipping",
	"win32",
	"win64",
	"x64",
	"x86",
	"x86_64",
]);

/**
 * The folder named after the game: the exe's own, climbing past build-output folders. Unreal puts
 * `Binaries` under a project folder (`<Game>\<Project>\Binaries\Win64`), so that climbs one more.
 */
export const gameDir = (exe: string): string => {
	let dir = win.dirname(exe);
	let unreal = false;
	while (
		BUILD_DIRS.has(win.basename(dir).toLowerCase()) &&
		win.dirname(dir) !== dir
	) {
		unreal ||= win.basename(dir).toLowerCase() === "binaries";
		dir = win.dirname(dir);
	}
	return unreal && win.dirname(dir) !== dir ? win.dirname(dir) : dir;
};

/** Comparable form: no quotes, backslashes, no trailing separator, lower case. */
const norm = (p: string): string =>
	win
		.normalize(p.trim().replace(/^"|"$/g, ""))
		.replace(/\\+$/, "")
		.toLowerCase();

/**
 * The Uninstall entry for `exe`: the deepest `InstallLocation` holding it, else the entry whose
 * `DisplayIcon` is the exe itself. A drive root is never an install location.
 */
export const appFor = (exe: string, apps: readonly App[]): App | undefined => {
	const e = norm(exe);
	let best: App | undefined;
	let depth = 3;
	for (const a of apps) {
		const d = a.name && a.dir ? norm(a.dir) : "";
		if (d.length > depth && e.startsWith(`${d}\\`)) {
			best = a;
			depth = d.length;
		}
	}
	return (
		best ??
		apps.find(
			(a) => a.name && a.icon && norm(a.icon.replace(/,\s*-?\d+$/, "")) === e,
		)
	);
};

/** Stable per exe and URL-safe: the library id is `windows-games:<id>`. */
export const externalId = (exe: string): string =>
	createHash("sha256").update(norm(exe)).digest("hex").slice(0, 16);

export const toEntry = (exe: string, app: App | undefined): ProviderEntry => ({
	external_id: externalId(exe),
	title: app?.name ?? (win.basename(gameDir(exe)) || win.parse(exe).name),
	// The exe itself: the host runs it only while a signed-in user's Game Bar list names it.
	launch: { kind: "gamebar", value: exe },
	detect: { exe },
	platform: "PC",
	...(app?.publisher ? { publisher: app.publisher } : {}),
});

/**
 * One entry per game exe that still exists and no launcher owns, first spelling wins. An exe the
 * runner may not stat stays: the host runs it as the signed-in user, who can.
 */
export const gamesFrom = (
	dump: Dump,
	list: (dir: string) => string[] = listDir,
	missing: (exe: string) => boolean = (exe) => fileAccess(exe) === "missing",
): ProviderEntry[] => {
	const seen = new Set<string>();
	const out: ProviderEntry[] = [];
	for (const exe of dump.exes) {
		const id = externalId(exe);
		if (seen.has(id)) continue;
		seen.add(id);
		if (!validExe(exe) || RUNTIMES.has(win.basename(exe).toLowerCase())) {
			continue;
		}
		if (launcherOwned(exe, list) || missing(exe)) continue;
		out.push(toEntry(exe, appFor(exe, dump.apps)));
	}
	return out;
};

/** The one-time grant a user runs so the runner (LocalService) can read their Game Bar list. */
export const GRANT_COMMAND =
	"$k = 'HKCU:\\System\\GameConfigStore'; $acl = Get-Acl $k; $acl.AddAccessRule((New-Object System.Security.AccessControl.RegistryAccessRule('NT AUTHORITY\\LocalService', 'ReadKey', 'ContainerInherit', 'None', 'Allow'))); Set-Acl $k $acl";

/** Each denied hive is named once per runner process, not on every poll. */
const warned = new Set<string>();

const windows = process.platform === "win32";

export const plugin = defineLibraryPlugin({
	// One string: plugin id, provider id and store claim, matching the package and repo names.
	name: "windows-games",
	title: "Windows games",
	configSchema: WindowsGamesConfig,

	// Game Bar ships with every Windows 10 and 11 install.
	detect: () => Effect.sync(() => windows),

	scan: () =>
		Effect.gen(function* () {
			if (!windows) return [];
			const dump = readDump();
			if (!dump) {
				yield* Effect.logWarning(
					"Game Bar list did not read: powershell.exe exited with an error or printed no JSON",
				);
				return [];
			}
			for (const user of dump.denied.filter((u) => !warned.has(u))) {
				warned.add(user);
				yield* Effect.logWarning(
					`Games ${user} played stay hidden until the host may read their Game Bar list. ` +
						`Run this once in PowerShell, signed in as ${user}: ${GRANT_COMMAND}`,
				);
			}
			return gamesFrom(dump);
		}),

	// No `watchDirs`: Game Bar writes its list to the registry, which no filesystem watch sees.
	// The kit's poll picks up a newly played game.
});
