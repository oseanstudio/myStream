// Emulator registry + detection (design §6). Same data-driven shape as the platform registry: each
// emulator declares how to find it per-OS (PATH command, Flatpak app id, or known install path), the
// RetroArch cores directories to scan, and the launch-command template. Detection is best-effort and
// **injectable** (the `DetectEnv` seam) so it is unit-testable without a real machine.

import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { dirAccess, fileAccess } from "@punktfunk/plugin-kit/library";
// The DefaultLaunch/EmulatorDef/DetectedEmulator TYPES are contract-owned (shared with
// the UI); this module owns the DATA and the detection logic (DetectEnv stays an
// injectable IO seam local to the plugin).
import type {
	BlockedPath,
	Config,
	DefaultLaunch,
	DetectedEmulator,
	EmulatorDef,
} from "@rom-manager/contract";
import { type Os, quoteFor } from "./quote.js";

export type { BlockedPath, DefaultLaunch, DetectedEmulator, EmulatorDef };

export const EMULATORS: EmulatorDef[] = [
	{
		id: "retroarch",
		name: "RetroArch",
		detect: {
			linux: ["retroarch", "flatpak:org.libretro.RetroArch"],
			windows: [
				"%APPDATA%\\RetroArch\\retroarch.exe",
				"C:\\RetroArch-Win64\\retroarch.exe",
				"C:\\RetroArch\\retroarch.exe",
			],
		},
		coresDir: {
			linux: [
				"~/.config/retroarch/cores",
				"~/.var/app/org.libretro.RetroArch/config/retroarch/cores",
			],
			windows: ["%APPDATA%\\RetroArch\\cores", "C:\\RetroArch-Win64\\cores"],
		},
		template: "{exe} -f -L {core} {rom}",
		supportsArchives: true,
	},
	{
		id: "dolphin",
		name: "Dolphin",
		detect: {
			linux: ["dolphin-emu", "flatpak:org.DolphinEmu.dolphin-emu"],
			windows: [
				"C:\\Program Files\\Dolphin-x64\\Dolphin.exe",
				"%LOCALAPPDATA%\\Dolphin\\Dolphin.exe",
			],
		},
		template: "{exe} -b -e {rom}",
		supportsArchives: false,
	},
	{
		id: "pcsx2",
		name: "PCSX2",
		detect: {
			linux: ["pcsx2-qt", "pcsx2", "flatpak:net.pcsx2.PCSX2"],
			windows: [
				"C:\\Program Files\\PCSX2\\pcsx2-qt.exe",
				"C:\\Program Files (x86)\\PCSX2\\pcsx2-qt.exe",
			],
		},
		template: "{exe} -batch -fullscreen -- {rom}",
		supportsArchives: false,
	},
	{
		id: "duckstation",
		name: "DuckStation",
		detect: {
			linux: [
				"duckstation-qt",
				"duckstation",
				"flatpak:org.duckstation.DuckStation",
			],
			windows: [
				"C:\\Program Files\\DuckStation\\duckstation-qt-x64-ReleaseLTCG.exe",
				"C:\\Program Files\\DuckStation\\duckstation.exe",
			],
		},
		template: "{exe} -batch -fullscreen -- {rom}",
		supportsArchives: true,
	},
	{
		id: "ppsspp",
		name: "PPSSPP",
		detect: {
			linux: ["PPSSPPSDL", "PPSSPPQt", "ppsspp", "flatpak:org.ppsspp.PPSSPP"],
			windows: [
				"C:\\Program Files\\PPSSPP\\PPSSPPWindows64.exe",
				"C:\\Program Files\\PPSSPP\\PPSSPPWindows.exe",
			],
		},
		template: "{exe} --fullscreen {rom}",
		supportsArchives: false,
	},
	{
		id: "mgba",
		name: "mGBA",
		detect: {
			linux: ["mgba-qt", "mgba", "flatpak:io.mgba.mGBA"],
			windows: ["C:\\Program Files\\mGBA\\mGBA.exe"],
		},
		template: "{exe} -f {rom}",
		supportsArchives: true,
	},
	{
		id: "melonds",
		name: "melonDS",
		detect: {
			linux: ["melonDS", "melonds", "flatpak:net.kuribo64.melonDS"],
			windows: ["C:\\Program Files\\melonDS\\melonDS.exe"],
		},
		template: "{exe} -f {rom}",
		supportsArchives: false,
	},
	{
		id: "flycast",
		name: "Flycast",
		detect: {
			linux: ["flycast", "flatpak:org.flycast.Flycast"],
			windows: ["C:\\Program Files\\Flycast\\flycast.exe"],
		},
		template: "{exe} {rom}",
		supportsArchives: true,
	},
	{
		id: "xemu",
		name: "xemu",
		detect: {
			linux: ["xemu", "flatpak:app.xemu.xemu"],
			windows: ["C:\\Program Files\\xemu\\xemu.exe"],
		},
		template: "{exe} -full-screen -dvd_path {rom}",
		supportsArchives: false,
	},
	{
		id: "azahar",
		name: "Azahar (3DS)",
		detect: {
			linux: ["azahar", "flatpak:org.azahar_emu.Azahar"],
			windows: ["%LOCALAPPDATA%\\Azahar\\azahar.exe"],
		},
		template: "{exe} {rom}",
		supportsArchives: false,
		contested: true,
	},
	{
		id: "ryujinx",
		name: "Ryujinx (Switch)",
		detect: {
			// Ryubing's Flatpak replaced the original, which left Flathub; old installs still launch.
			linux: [
				"Ryujinx",
				"ryujinx",
				"flatpak:io.github.ryubing.Ryujinx",
				"flatpak:org.ryujinx.Ryujinx",
			],
			// Ships as a portable archive, so there is no install path — only conventions. `%APPDATA%`
			// is where its DATA lives and so where people extract it; the other two are the next most
			// common. A copy anywhere else needs a `custom-*` entry.
			windows: [
				"%APPDATA%\\Ryujinx\\Ryujinx.exe",
				"%USERPROFILE%\\Ryujinx\\Ryujinx.exe",
				"C:\\Ryujinx\\Ryujinx.exe",
			],
		},
		template: "{exe} {rom}",
		supportsArchives: false,
		contested: true,
	},
	{
		id: "eden",
		name: "Eden (Switch)",
		detect: {
			linux: ["eden", "flatpak:dev.eden_emu.eden"],
			// The Windows build is a zip that is extracted anywhere; these are where it usually
			// lands. `%APPDATA%\eden` is also where its DATA lives, as for Ryujinx. A copy
			// elsewhere takes an Add emulator entry with its path.
			windows: [
				"%APPDATA%\\eden\\eden.exe",
				"%LOCALAPPDATA%\\eden\\eden.exe",
				"%USERPROFILE%\\eden\\eden.exe",
				"C:\\eden\\eden.exe",
			],
		},
		template: "{exe} -f -g {rom}",
		supportsArchives: false,
		contested: true,
	},
	{
		id: "supermodel",
		name: "Supermodel (Model 3)",
		detect: {
			linux: ["supermodel", "flatpak:com.supermodel3.Supermodel"],
			windows: ["C:\\Supermodel\\Supermodel.exe"],
		},
		// The ROM set is the zip itself.
		template: "{exe} {rom} -fullscreen",
		supportsArchives: true,
	},
	{
		id: "shadps4",
		name: "shadPS4 (PS4)",
		detect: {
			// The SDL core; the Flathub app starts its Qt launcher instead.
			linux: ["shadps4"],
			windows: [
				"C:\\shadPS4\\shadPS4.exe",
				"%LOCALAPPDATA%\\shadPS4\\shadPS4.exe",
			],
		},
		template: "{exe} --fullscreen=true -g {rom}",
		supportsArchives: false,
	},
	// ── Folder-shaped systems (the ROM is a directory; see `Platform.folder`) ─────────────────
	{
		id: "rpcs3",
		name: "RPCS3 (PS3)",
		detect: {
			linux: ["rpcs3", "flatpak:net.rpcs3.RPCS3"],
			windows: ["%LOCALAPPDATA%\\RPCS3\\rpcs3.exe", "C:\\RPCS3\\rpcs3.exe"],
		},
		// Takes the game's EBOOT.BIN directly, which is exactly what the folder marker resolves to.
		template: "{exe} --no-gui {rom}",
		supportsArchives: false,
	},
	{
		id: "cemu",
		name: "Cemu (Wii U)",
		detect: {
			linux: ["Cemu", "cemu", "flatpak:info.cemu.Cemu"],
			windows: ["C:\\Cemu\\Cemu.exe", "%LOCALAPPDATA%\\Cemu\\Cemu.exe"],
		},
		// `-g` takes either the unpacked `code/*.rpx` or a single-file `.wua`/`.wud`, so one template
		// serves both shapes this platform ships in.
		template: "{exe} -f -g {rom}",
		supportsArchives: false,
	},
	{
		id: "vita3k",
		name: "Vita3K (PS Vita)",
		detect: {
			linux: ["Vita3K", "vita3k", "flatpak:org.vita3k.Vita3K"],
			windows: ["%LOCALAPPDATA%\\Vita3K\\Vita3K\\Vita3K.exe"],
		},
		// ⚠ Vita3K's preferred handle is an installed title id rather than a path; `--run` with the
		// app's eboot is the closest path-shaped form and is the least verified template here. The
		// operator can correct it in place — a custom `emulators[]` entry reusing this id replaces
		// it. Deliberately NOT flagged `contested`: that badge means a legally disputed emulator
		// (Azahar, Ryujinx), not an unverified command line.
		template: "{exe} --run {rom}",
		supportsArchives: false,
	},
	{
		id: "xenia-canary",
		name: "Xenia Canary (Xbox 360)",
		detect: {
			// Linux: the AppImage the host installs, listed by the host rather than found on disk.
			linux: [],
			windows: ["C:\\xenia\\xenia.exe", "%LOCALAPPDATA%\\xenia\\xenia.exe"],
		},
		template: "{exe} --fullscreen {rom}",
		supportsArchives: false,
	},
	{
		id: "dosbox-staging",
		name: "DOSBox Staging",
		detect: {
			linux: ["dosbox-staging", "dosbox", "flatpak:io.github.dosbox-staging"],
			windows: [
				"C:\\Program Files\\dosbox-staging\\dosbox.exe",
				"C:\\Program Files (x86)\\DOSBox-Staging\\dosbox.exe",
			],
		},
		// Curated DOS collections ship a per-game `.conf` that mounts and autoexecs the game — that
		// file is the folder marker, and `-exit` makes the game's exit end the process (so the host
		// sees the launch finish instead of being left with a DOS prompt).
		template: "{exe} -conf {rom} -fullscreen -exit",
		supportsArchives: false,
	},
	{
		id: "scummvm",
		name: "ScummVM",
		detect: {
			linux: ["scummvm", "flatpak:org.scummvm.ScummVM"],
			windows: [
				"C:\\Program Files\\ScummVM\\scummvm.exe",
				"C:\\Program Files (x86)\\ScummVM\\scummvm.exe",
			],
		},
		// `-p <dir> --auto-detect` runs whatever ScummVM recognizes in that directory, so a
		// folder-per-game library needs no per-game ids in our config.
		template: "{exe} -f -p {rom} --auto-detect",
		supportsArchives: false,
	},
];

const BY_ID = new Map(EMULATORS.map((e) => [e.id, e]));

/** Look up a built-in emulator def by id. */
export const emulatorById = (id: string): EmulatorDef | undefined =>
	BY_ID.get(id);

/** The Flatpak app ids the registry names for `def`, in its order. */
export const flatpakIds = (def: Pick<EmulatorDef, "detect">): string[] =>
	def.detect.linux
		.concat(def.detect.windows ?? [])
		.filter((c) => c.startsWith("flatpak:"))
		.map((c) => c.slice("flatpak:".length));

/** The `exec` template running Flatpak `appId`: `<id>-flatpak` for the first, `-flatpak-<n>` after. */
export const flatpakTemplate = (
	def: Pick<EmulatorDef, "id" | "detect">,
	appId: string | null | undefined,
): string => {
	const n = appId ? flatpakIds(def).indexOf(appId) : 0;
	return n > 0 ? `${def.id}-flatpak-${n + 1}` : `${def.id}-flatpak`;
};

const withBuiltinPaths = (a: ReadonlyArray<string>, b: ReadonlyArray<string>) =>
	[...a, ...b].filter((p, i, all) => all.indexOf(p) === i);

/**
 * Merge built-in emulators with operator-defined ones (config `emulators[]`, `custom-*`
 * templates). An entry reusing a built-in's id replaces its name and command, but its detection
 * paths come first and the built-in's follow: an entry that only adds the path of a portable copy
 * must not make an installed one vanish.
 */
export const resolveEmulators = (
	overrides?: ReadonlyArray<EmulatorDef>,
): Map<string, EmulatorDef> => {
	const merged = new Map(BY_ID);
	for (const e of overrides ?? []) {
		const own = BY_ID.get(e.id);
		const coresDir = e.coresDir ?? own?.coresDir;
		merged.set(
			e.id,
			own
				? {
						...e,
						detect: {
							linux: withBuiltinPaths(e.detect.linux, own.detect.linux),
							windows: withBuiltinPaths(e.detect.windows, own.detect.windows),
						},
						...(coresDir ? { coresDir } : {}),
					}
				: e,
		);
	}
	return merged;
};

// ---------------------------------------------------------------- detection

/**
 * Why a candidate path is unusable. `denied` is not a missing install: the path is there and this
 * process may not read it, so its parent directory becomes an operator-review request.
 */
export type Access = "ok" | "missing" | "denied";

/** The I/O surface detection needs — injected so detection is unit-testable. */
export interface DetectEnv {
	os: Os;
	/** Resolve a bare command on PATH to an absolute path, or `null`. */
	which(cmd: string): string | null;
	/** Is this absolute path present, absent, or present but unreadable? */
	access(p: string): Access;
	/** Is a Flatpak app installed? */
	flatpakInstalled(appId: string): boolean;
	/** List a directory's entries (`[]` if missing/unreadable). */
	listDir(p: string): string[];
	/**
	 * Every absolute path one candidate could mean, most likely first. Usually one — but a Windows
	 * `%APPDATA%` expands once per real user profile, because the process doing the expanding is
	 * the plugin runner and its own profile is never the operator's.
	 */
	candidates(p: string): string[];
}

const FLATPAK_ID_RE = /^[A-Za-z][A-Za-z0-9._-]+$/;

const looksLikePath = (s: string): boolean =>
	s.includes("/") ||
	s.includes("\\") ||
	s.startsWith("~") ||
	s.includes("%") ||
	/^[A-Za-z]:/.test(s);

/** A detect entry the host resolves from PATH: neither a path nor a Flatpak. */
export const isCommand = (entry: string): boolean =>
	!entry.startsWith("flatpak:") && !looksLikePath(entry);

/**
 * The manifest template that runs `cmd` by name. The host refuses a `/usr/bin/…` path argument
 * (no root covers it), so a program found on PATH launches through its own template.
 */
export const pathTemplate = (emulator: string, cmd: string): string =>
	`${emulator}-bin-${cmd}`;

/** Quote an absolute path into a verbatim `{exe}` token, or `null` if it can't be safely quoted. */
const exeTokenFor = (os: Os, absPath: string): string | null => {
	const q = quoteFor(os)(absPath);
	return q.ok ? q.value : null;
};

/** The RetroArch core file suffix for a host OS. */
const coreSuffix = (o: Os): string => (o === "windows" ? ".dll" : ".so");

/** Scan cores directories for `<name>_libretro.<ext>` files → sorted core base names. */
const scanCores = (
	env: DetectEnv,
	dirs: ReadonlyArray<string>,
): { coresDir?: string; cores: string[] } => {
	const suffix = `_libretro${coreSuffix(env.os)}`;
	const expanded = dirs.flatMap((raw) => env.candidates(raw));
	for (const dir of expanded) {
		const names = env
			.listDir(dir)
			.filter((f) => f.endsWith(suffix))
			.map((f) => f.slice(0, -suffix.length))
			.sort();
		if (names.length > 0) return { coresDir: dir, cores: names };
	}
	// No cores found, but report the first candidate dir so launch can still form a path.
	const firstExisting = expanded.find((d) => env.access(d) === "ok");
	return { coresDir: firstExisting, cores: [] };
};

/** Detect a single emulator, or `null` if not installed. Pure over the injected `DetectEnv`. */
export const detectEmulator = (
	def: EmulatorDef,
	env: DetectEnv,
): DetectedEmulator | null => {
	const candidates =
		env.os === "windows" ? def.detect.windows : def.detect.linux;
	let exeToken: string | null = null;
	let via: DetectedEmulator["via"] | null = null;
	let exePath: string | undefined;
	let appId: string | undefined;
	for (const entry of candidates) {
		if (entry.startsWith("flatpak:")) {
			const id = entry.slice("flatpak:".length);
			if (FLATPAK_ID_RE.test(id) && env.flatpakInstalled(id)) {
				exeToken = `flatpak run ${id}`;
				via = "flatpak";
				appId = id;
				break;
			}
		} else if (looksLikePath(entry)) {
			const abs = env.candidates(entry).find((c) => env.access(c) === "ok");
			if (abs) {
				const t = exeTokenFor(env.os, abs);
				if (t) {
					exeToken = t;
					via = "file";
					exePath = abs;
					break;
				}
			}
		} else {
			const abs = env.which(entry);
			if (abs) {
				const t = exeTokenFor(env.os, abs);
				if (t) {
					exeToken = t;
					via = "path";
					exePath = abs;
					break;
				}
			}
		}
	}
	if (!exeToken || !via) return null;

	// Built mutable, returned as the (readonly) contract type.
	const found: {
		-readonly [K in keyof DetectedEmulator]: DetectedEmulator[K];
	} = {
		id: def.id,
		name: def.name,
		template: def.template,
		supportsArchives: def.supportsArchives,
		contested: def.contested,
		exeToken,
		exePath,
		appId,
		via,
	};
	if (def.coresDir) {
		const dirs =
			env.os === "windows" ? def.coresDir.windows : def.coresDir.linux;
		const { coresDir, cores } = scanCores(env, dirs);
		found.coresDir = coresDir;
		found.cores = cores;
	}
	return found;
};

/** One row of the host's `GET /emulators`, as far as launching needs it. */
export interface ManagedCopy {
	readonly id: string;
	/** The program, or `flatpak run <app id>`. */
	readonly exe: string;
	/** The folder the host grants for it, where a program copy lives. */
	readonly home?: string;
}

/**
 * Emulators the host installed (hermir), as detected ones: a Flatpak launches through the
 * registry's own template, a program through `{exe}` under the folder the host granted. A
 * managed RetroArch's cores are scanned like a found one's — the Flatpak's own folder, or
 * `cores` beside the program — so the cores it lacks get asked for.
 */
export const managedDetected = (
	rows: ReadonlyArray<ManagedCopy>,
	defs: Map<string, EmulatorDef>,
	env: DetectEnv,
): DetectedEmulator[] => {
	const os = env.os;
	const out: DetectedEmulator[] = [];
	for (const row of rows) {
		const def = defs.get(row.id);
		if (!def) continue;
		const base = {
			id: def.id,
			name: def.name,
			template: def.template,
			supportsArchives: def.supportsArchives,
			contested: def.contested,
		};
		const app = row.exe.startsWith("flatpak run ")
			? row.exe.slice("flatpak run ".length)
			: undefined;
		if (app) {
			if (!FLATPAK_ID_RE.test(app)) continue;
			const dirs = (def.coresDir?.linux ?? []).filter((d) =>
				d.includes(`/.var/app/${app}/`),
			);
			out.push({
				...base,
				exeToken: row.exe,
				appId: app,
				via: "flatpak",
				...(def.coresDir ? scanCores(env, dirs) : {}),
			});
			continue;
		}
		const exeToken = exeTokenFor(os, row.exe);
		if (!exeToken) continue;
		const dir = row.exe.replace(/[\\/][^\\/]*$/, "");
		const cores = `${dir}${os === "windows" ? "\\" : "/"}cores`;
		out.push({
			...base,
			exeToken,
			exePath: row.exe,
			via: "file",
			...(def.coresDir ? { ...scanCores(env, [cores]), coresDir: cores } : {}),
		});
	}
	return out;
};

/** Detect every emulator in the registry that is installed. */
export const detectAll = (
	env: DetectEnv,
	defs: Iterable<EmulatorDef> = EMULATORS,
): DetectedEmulator[] => {
	const out: DetectedEmulator[] = [];
	for (const def of defs) {
		const d = detectEmulator(def, env);
		if (d) out.push(d);
	}
	return out;
};

/** The folder to request for a candidate path, using the candidate OS's separator rules. */
const containingDir = (o: Os, p: string): string =>
	o === "windows" ? path.win32.dirname(p) : path.posix.dirname(p);

/**
 * Candidate directories that EXIST but this process may not read — reported so the console can
 * ask the host instead of showing a silent "not installed". A denied path is operator-facing
 * diagnostics, not part of the detection result, and the walk is a few dozen stats.
 */
export const blockedPaths = (
	env: DetectEnv,
	defs: Iterable<EmulatorDef> = EMULATORS,
): BlockedPath[] => {
	const out: BlockedPath[] = [];
	for (const def of defs) {
		const entries =
			env.os === "windows" ? def.detect.windows : def.detect.linux;
		for (const entry of entries) {
			if (entry.startsWith("flatpak:") || !looksLikePath(entry)) continue;
			for (const c of env.candidates(entry)) {
				if (env.access(c) !== "denied") continue;
				const dir = containingDir(env.os, c);
				if (out.some((b) => b.path === dir)) continue;
				out.push({ path: dir });
			}
		}
	}
	return out;
};

/**
 * Configured ROM roots and emulator folders detection may inspect, before existence filtering.
 * Candidate files are reduced to their parent directories because the host grants folders.
 */
export const wantedDirs = (
	env: DetectEnv,
	config: Pick<Config, "roots" | "emulators">,
): string[] => {
	const out = new Set(
		config.roots.map((root) => root.dir.trim()).filter((dir) => dir !== ""),
	);
	for (const def of resolveEmulators(config.emulators).values()) {
		const detected =
			env.os === "windows" ? def.detect.windows : def.detect.linux;
		for (const entry of detected) {
			if (!looksLikePath(entry)) continue;
			for (const c of env.candidates(entry)) {
				out.add(containingDir(env.os, c));
			}
		}
		for (const entry of def.coresDir?.[env.os] ?? []) {
			for (const c of env.candidates(entry)) out.add(c);
		}
	}
	return [...out];
};

// ---------------------------------------------------------------- default DetectEnv (Bun/node)

const expandPathReal = (o: Os, p: string, profile?: string): string => {
	let out = p;
	if (out.startsWith("~")) out = path.join(os.homedir(), out.slice(1));
	if (o === "windows") {
		out = out.replace(/%([^%]+)%/g, (_m, name: string) => {
			const known = profile && USER_VARS[name.toUpperCase()];
			return known ? known(profile) : (process.env[name] ?? "");
		});
	} else {
		out = out.replace(
			/\$(\w+)/g,
			(_m, name: string) => process.env[name] ?? "",
		);
	}
	return out;
};

/** The Windows variables that name a place inside ONE user's profile, as offsets from its root. */
const USER_VARS: Record<string, (profile: string) => string> = {
	USERPROFILE: (p) => p,
	APPDATA: (p) => `${p}\\AppData\\Roaming`,
	LOCALAPPDATA: (p) => `${p}\\AppData\\Local`,
};

/** Every real user profile directory on this box (`Public`/`Default` are not people). */
const windowsProfiles = (): string[] => {
	const base = `${process.env.SystemDrive ?? "C:"}\\Users`;
	try {
		return fs
			.readdirSync(base, { withFileTypes: true })
			.filter(
				(e) => e.isDirectory() && !/^(Public|Default|All Users)$/i.test(e.name),
			)
			.map((e) => `${base}\\${e.name}`);
	} catch {
		return [];
	}
};

/**
 * One raw candidate → every path it could mean. On Windows a user variable is expanded once per
 * real profile FIRST, because this process is the plugin runner (`LocalService`) and its own
 * `%APPDATA%` is `C:\Windows\ServiceProfiles\…`, which no operator ever installs into. The
 * runner's own expansion stays last so a non-profile variable (`%ProgramFiles%`) still resolves.
 */
const candidatesReal = (o: Os, p: string): string[] => {
	const own = expandPathReal(o, p);
	if (o !== "windows" || !/%(USERPROFILE|APPDATA|LOCALAPPDATA)%/i.test(p)) {
		return [own];
	}
	const perProfile = windowsProfiles().map((d) => expandPathReal(o, p, d));
	return [...perProfile, own].filter((c, i, all) => all.indexOf(c) === i);
};

/**
 * Where Flatpak deploys apps, system-wide and per user. Declared as manifest reads: the sandbox
 * shows neither, so `flatpak info` inside it finds nothing.
 */
export const FLATPAK_APP_DIRS = [
	"/var/lib/flatpak/app",
	"~/.local/share/flatpak/app",
];

/** Run a command and return whether it exited 0 (used for `flatpak info`). Bun-first. */
const runOk = (cmd: string, args: string[]): boolean => {
	try {
		const bun = (globalThis as { Bun?: typeof import("bun") }).Bun;
		if (bun) {
			const r = bun.spawnSync([cmd, ...args], {
				stdout: "ignore",
				stderr: "ignore",
			});
			return r.exitCode === 0;
		}
	} catch {
		return false;
	}
	return false;
};

/** The production detection environment for the current host. */
export const realDetectEnv = (): DetectEnv => {
	const o: Os = process.platform === "win32" ? "windows" : "linux";
	return {
		os: o,
		which(cmd) {
			const bun = (
				globalThis as { Bun?: { which?: (c: string) => string | null } }
			).Bun;
			if (bun?.which) return bun.which(cmd);
			return null;
		},
		// The errno classification lives in the kit so every scanner agrees on what "denied" means.
		// A candidate is an emulator (a file) or a RetroArch cores dir, so both shapes are tried.
		access(p) {
			const asFile = fileAccess(p);
			return asFile === "missing" ? dirAccess(p) : asFile;
		},
		// A deployed app has `<installation>/app/<id>/current`. `flatpak info` still finds a
		// custom installation when the plugin runs outside the sandbox.
		flatpakInstalled(appId) {
			if (o === "windows") return false;
			return (
				FLATPAK_APP_DIRS.some((dir) =>
					fs.existsSync(path.join(expandPathReal(o, dir), appId, "current")),
				) || runOk("flatpak", ["info", appId])
			);
		},
		listDir(p) {
			try {
				return fs.readdirSync(p);
			} catch {
				return [];
			}
		},
		candidates: (p) => candidatesReal(o, p),
	};
};
