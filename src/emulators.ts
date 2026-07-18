// Emulator registry + detection (design §6). Same data-driven shape as the platform registry: each
// emulator declares how to find it per-OS (PATH command, Flatpak app id, or known install path), the
// RetroArch cores directories to scan, and the launch-command template. Detection is best-effort and
// **injectable** (the `DetectEnv` seam) so it is unit-testable without a real machine.

import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { type Os, quoteFor } from "./quote.js";

/** A platform's default (or a per-platform/per-game override) launcher choice. */
export interface DefaultLaunch {
	/** Emulator id (`retroarch`, `dolphin`, …) — a key into {@link EMULATORS} or a `custom-*` template. */
	emulator: string;
	/** RetroArch core base name (`snes9x`) — required for `retroarch`, ignored otherwise. */
	core?: string;
	/** Operator-typed extra args, appended verbatim (trusted). */
	extraArgs?: string;
}

export interface EmulatorDef {
	id: string;
	name: string;
	/**
	 * How to find the emulator, tried in order. An entry is one of: `"flatpak:<app-id>"`, a path
	 * (contains a separator, `~`, or an env var like `%APPDATA%`), or a bare PATH command.
	 */
	detect: { linux: string[]; windows: string[] };
	/** RetroArch cores directories to scan for available cores (per-OS), first existing wins. */
	coresDir?: { linux: string[]; windows: string[] };
	/** Launch template — `{exe}` (verbatim launcher), `{core}`/`{rom}` (quoted). */
	template: string;
	/** Whether the emulator can load `.zip`/`.7z` directly (archive gating, design §5). */
	supportsArchives: boolean;
	/** Contested legal status (design Q4): shipped as a built-in def but flagged in the UI. */
	contested?: boolean;
}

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
		template: "{exe} {rom}",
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
			linux: ["Ryujinx", "ryujinx", "flatpak:org.ryujinx.Ryujinx"],
			windows: ["%APPDATA%\\Ryujinx\\Ryujinx.exe"],
		},
		template: "{exe} {rom}",
		supportsArchives: false,
		contested: true,
	},
];

const BY_ID = new Map(EMULATORS.map((e) => [e.id, e]));

/** Look up a built-in emulator def by id. */
export const emulatorById = (id: string): EmulatorDef | undefined =>
	BY_ID.get(id);

/** Merge built-in emulators with operator-defined ones (config `emulators[]`, `custom-*` templates). */
export const resolveEmulators = (
	overrides?: EmulatorDef[],
): Map<string, EmulatorDef> => {
	const merged = new Map(BY_ID);
	for (const e of overrides ?? []) merged.set(e.id, e);
	return merged;
};

// ---------------------------------------------------------------- detection

/** The I/O surface detection needs — injected so detection is unit-testable. */
export interface DetectEnv {
	os: Os;
	/** Resolve a bare command on PATH to an absolute path, or `null`. */
	which(cmd: string): string | null;
	/** Does this absolute path exist? */
	fileExists(p: string): boolean;
	/** Is a Flatpak app installed? */
	flatpakInstalled(appId: string): boolean;
	/** List a directory's entries (`[]` if missing/unreadable). */
	listDir(p: string): string[];
	/** Expand `~` and env vars (`%VAR%` on Windows, `$VAR` on POSIX). */
	expandPath(p: string): string;
}

export interface DetectedEmulator {
	id: string;
	name: string;
	template: string;
	supportsArchives: boolean;
	contested?: boolean;
	/** The `{exe}` token, verbatim: a per-OS-quoted absolute path, or `flatpak run <app-id>`. */
	exeToken: string;
	/** Raw absolute executable path (path/file detection) — for deriving a kill target ("close on end"). */
	exePath?: string;
	/** Flatpak app id (flatpak detection) — for `flatpak kill <appId>`. */
	appId?: string;
	/** How it was located (UI). */
	via: "path" | "file" | "flatpak";
	/** RetroArch cores dir that exists, and the core base names found in it. */
	coresDir?: string;
	cores?: string[];
}

const FLATPAK_ID_RE = /^[A-Za-z][A-Za-z0-9._-]+$/;

const looksLikePath = (s: string): boolean =>
	s.includes("/") ||
	s.includes("\\") ||
	s.startsWith("~") ||
	s.includes("%") ||
	/^[A-Za-z]:/.test(s);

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
	dirs: string[],
): { coresDir?: string; cores: string[] } => {
	const suffix = `_libretro${coreSuffix(env.os)}`;
	for (const raw of dirs) {
		const dir = env.expandPath(raw);
		const names = env
			.listDir(dir)
			.filter((f) => f.endsWith(suffix))
			.map((f) => f.slice(0, -suffix.length))
			.sort();
		if (names.length > 0) return { coresDir: dir, cores: names };
	}
	// No cores found, but report the first candidate dir so launch can still form a path.
	const firstExisting = dirs.map((d) => env.expandPath(d)).find(env.fileExists);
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
			const abs = env.expandPath(entry);
			if (env.fileExists(abs)) {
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

	const found: DetectedEmulator = {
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

// ---------------------------------------------------------------- default DetectEnv (Bun/node)

const expandPathReal = (o: Os, p: string): string => {
	let out = p;
	if (out.startsWith("~")) out = path.join(os.homedir(), out.slice(1));
	if (o === "windows") {
		out = out.replace(
			/%([^%]+)%/g,
			(_m, name: string) => process.env[name] ?? "",
		);
	} else {
		out = out.replace(
			/\$(\w+)/g,
			(_m, name: string) => process.env[name] ?? "",
		);
	}
	return out;
};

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
		fileExists(p) {
			try {
				return fs.existsSync(p);
			} catch {
				return false;
			}
		},
		flatpakInstalled(appId) {
			if (o === "windows") return false;
			return runOk("flatpak", ["info", appId]);
		},
		listDir(p) {
			try {
				return fs.readdirSync(p);
			} catch {
				return [];
			}
		},
		expandPath: (p) => expandPathReal(o, p),
	};
};
