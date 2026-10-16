// The Windows games library source: every game Windows itself recognised — Game Bar's list in each
// signed-in user's `System\GameConfigStore` — minus the installs a launcher plugin already covers.
// It is the catch-all for titles no store lists: a standalone installer, a portable folder, a
// DRM-free download. An entry names the game's exe; the host re-reads the same list before it
// runs it, so nothing else can be launched through this source.
//
// Windows only: `detect` is false and `scan` is `[]` anywhere else.
import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import {
	defineLibraryPlugin,
	fileAccess,
	listDir,
} from "@punktfunk/plugin-kit/library";
import type { ProviderEntry } from "@punktfunk/plugin-kit/wire";
import { Effect, Schema } from "effect";
import {
	available,
	ERROR_ACCESS_DENIED,
	HKEY_LOCAL_MACHINE,
	HKEY_USERS,
	stringValue,
	subKeys,
	withKey,
} from "./registry.js";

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

const text = (v: string | undefined): string | undefined =>
	v !== undefined && v.trim() !== "" ? v.trim() : undefined;

/** Both views of the uninstall list; a 32-bit installer writes under `WOW6432Node`. */
const UNINSTALL_KEYS = [
	"SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall",
	"SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall",
];
const PROFILES = "SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\ProfileList";

/** A user's name for a warning: their profile folder's, else the SID itself. */
const userName = (sid: string): string => {
	const read = withKey(HKEY_LOCAL_MACHINE, PROFILES, (k) =>
		stringValue(k, sid, "ProfileImagePath"),
	);
	const home = "value" in read ? text(read.value) : undefined;
	return home ? win.basename(home) : sid;
};

/**
 * Every signed-in user's Game Bar list and every uninstall entry, from the registry itself.
 * `undefined` only when the registry cannot be read at all.
 */
export const readDump = (): Dump | undefined => {
	if (!available()) return undefined;
	const exes: string[] = [];
	const denied: string[] = [];
	for (const sid of subKeys(HKEY_USERS)) {
		if (!/^S-1-(5-21|12-1)-[0-9-]+$/.test(sid)) continue;
		const read = withKey(
			HKEY_USERS,
			`${sid}\\System\\GameConfigStore\\Children`,
			(k) =>
				subKeys(k).flatMap(
					(child) => text(stringValue(k, child, "MatchedExeFullPath")) ?? [],
				),
		);
		if ("value" in read) exes.push(...read.value);
		else if (read.error === ERROR_ACCESS_DENIED) denied.push(userName(sid));
	}
	const apps = UNINSTALL_KEYS.flatMap((root) => {
		const read = withKey(HKEY_LOCAL_MACHINE, root, (k) =>
			subKeys(k).map((n) => ({
				name: text(stringValue(k, n, "DisplayName")),
				publisher: text(stringValue(k, n, "Publisher")),
				dir: text(stringValue(k, n, "InstallLocation")),
				icon: text(stringValue(k, n, "DisplayIcon")),
			})),
		);
		return "value" in read ? read.value : [];
	});
	return { exes, denied, apps };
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

/** The markers above with a fixed name, which a stat finds where a listing is denied. */
const FIXED_MARKERS = [
	".egstore",
	".build.info",
	".itch",
	"fuel.json",
	"__installer",
];

/** Is `p` there? A stat this sandbox is denied still says it exists; a missing name says not. */
const present = (p: string): boolean => {
	try {
		fs.statSync(p);
		return true;
	} catch (e) {
		const code = (e as NodeJS.ErrnoException).code;
		return code === "EPERM" || code === "EACCES";
	}
};

/**
 * Is `exe` in a launcher's install? That title reaches the library through the launcher's own
 * plugin, with the id, art and launch that plugin gives it. The drive root is never listed.
 */
export const launcherOwned = (
	exe: string,
	list: (dir: string) => string[] = listDir,
	exists: (p: string) => boolean = present,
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
		// A launcher that locks its folder (Battle.net) hides the listing, not the marker.
		if (FIXED_MARKERS.some((m) => exists(win.join(dir, m)))) return true;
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

/**
 * The SID Windows gives the AppContainer named `punktfunk.plugin.<id>`: SHA-256 of the name in
 * UTF-16, its first 28 bytes as seven little-endian sub-authorities.
 */
export const packageSid = (id: string): string => {
	const hash = createHash("sha256")
		.update(Buffer.from(`punktfunk.plugin.${id}`.toLowerCase(), "utf16le"))
		.digest();
	const parts = Array.from({ length: 7 }, (_, i) => hash.readUInt32LE(i * 4));
	return `S-1-15-2-${parts.join("-")}`;
};

/**
 * The one-time grant a user runs so this plugin can read their Game Bar list: the runner's
 * account and this plugin's own package both need it inside the AppContainer.
 */
export const GRANT_COMMAND =
	"$k = 'HKCU:\\System\\GameConfigStore'; $acl = Get-Acl $k; " +
	`foreach ($s in 'S-1-5-19', '${packageSid("windows-games")}') { ` +
	"$acl.AddAccessRule((New-Object System.Security.AccessControl.RegistryAccessRule(" +
	"(New-Object System.Security.Principal.SecurityIdentifier $s), 'ReadKey', 'ContainerInherit', " +
	"'None', 'Allow'))) }; Set-Acl $k $acl";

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
					"Game Bar list did not read: advapi32 did not load",
				);
				return [];
			}
			for (const user of dump.denied.filter((u) => !warned.has(u))) {
				warned.add(user);
				yield* Effect.logWarning(
					`Games ${user} played stay hidden until the host may read their Game Bar list. ` +
						`A current host grants it; on this one, run this once in PowerShell, ` +
						`signed in as ${user}: ${GRANT_COMMAND}`,
				);
			}
			return gamesFrom(dump);
		}),

	// No `watchDirs`: Game Bar writes its list to the registry, which no filesystem watch sees.
	// The kit's poll picks up a newly played game.
});
