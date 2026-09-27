// Which RetroArch core plays each RomM platform, where RetroArch is on this host, and the `exec`
// launch that runs a downloaded ROM with it. The cores follow ROM Manager's defaults; the disc
// systems ROM Manager hands to standalone emulators get their usual RetroArch core here.
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import type { LaunchSpec } from "@punktfunk/plugin-kit/wire";

/** RomM platform slug → libretro core name (`<core>_libretro.so`). */
export const CORES: Readonly<Record<string, string>> = {
	nes: "mesen",
	fds: "mesen",
	snes: "snes9x",
	n64: "mupen64plus_next",
	gb: "gambatte",
	gbc: "gambatte",
	gba: "mgba",
	nds: "melonds",
	"pokemon-mini": "pokemini",
	virtualboy: "mednafen_vb",
	ngc: "dolphin",
	wii: "dolphin",
	genesis: "genesis_plus_gx",
	sms: "genesis_plus_gx",
	gamegear: "genesis_plus_gx",
	segacd: "genesis_plus_gx",
	sg1000: "genesis_plus_gx",
	sega32: "picodrive",
	saturn: "mednafen_saturn",
	dc: "flycast",
	psx: "swanstation",
	psp: "ppsspp",
	tg16: "mednafen_pce",
	"turbografx-cd": "mednafen_pce",
	supergrafx: "mednafen_supergrafx",
	"pc-fx": "mednafen_pcfx",
	"neo-geo-pocket": "mednafen_ngp",
	"neo-geo-pocket-color": "mednafen_ngp",
	wonderswan: "mednafen_wswan",
	"wonderswan-color": "mednafen_wswan",
	lynx: "mednafen_lynx",
	atari2600: "stella",
	atari5200: "a5200",
	atari7800: "prosystem",
	jaguar: "virtualjaguar",
	colecovision: "gearcoleco",
	vectrex: "vecx",
	"3do": "opera",
	arcade: "fbneo",
	neogeoaes: "fbneo",
	neogeomvs: "fbneo",
	c64: "vice_x64",
	amiga: "puae",
	msx: "bluemsx",
	zxs: "fuse",
	dos: "dosbox_pure",
};

export type RetroArch =
	/** `retroarch` on PATH: the manifest names the program, the plan passes none. */
	| { readonly via: "path"; readonly coresDirs: ReadonlyArray<string> }
	| { readonly via: "flatpak"; readonly coresDirs: ReadonlyArray<string> }
	/** An exe in a folder the operator gave the plugin. */
	| {
			readonly via: "file";
			readonly exe: string;
			readonly coresDirs: ReadonlyArray<string>;
	  };

const FLATPAK_ID = "org.libretro.RetroArch";

export interface Env {
	readonly platform: NodeJS.Platform;
	readonly home: string;
	readonly exists: (p: string) => boolean;
	readonly which: (cmd: string) => string | null;
}

export const realEnv = (): Env => ({
	platform: process.platform,
	home: os.homedir(),
	exists: (p) => fs.existsSync(p),
	which: (cmd) => Bun.which(cmd),
});

/**
 * RetroArch on this host: the operator's folder first, then `retroarch` on PATH, then the
 * Flatpak. Windows needs the folder: the host runs only an exe inside a folder it granted.
 */
export const findRetroArch = (
	folder: string | undefined,
	env: Env,
): RetroArch | undefined => {
	if (folder) {
		const names =
			env.platform === "win32" ? ["retroarch.exe"] : ["retroarch", "RetroArch"];
		const exe = names.map((n) => path.join(folder, n)).find(env.exists);
		if (exe) {
			return { via: "file", exe, coresDirs: [path.join(folder, "cores")] };
		}
	}
	if (env.platform !== "linux") return undefined;
	const userCores = path.join(env.home, ".config/retroarch/cores");
	if (env.which("retroarch")) {
		return {
			via: "path",
			coresDirs: [
				userCores,
				"/usr/lib/libretro",
				"/usr/lib/x86_64-linux-gnu/libretro",
				"/usr/lib64/libretro",
			],
		};
	}
	const flatpak = [
		path.join(env.home, ".local/share/flatpak/app", FLATPAK_ID),
		path.join("/var/lib/flatpak/app", FLATPAK_ID),
	].some(env.exists);
	if (flatpak) {
		return {
			via: "flatpak",
			coresDirs: [
				path.join(env.home, ".var/app", FLATPAK_ID, "config/retroarch/cores"),
			],
		};
	}
	return undefined;
};

/** The host's `name` parameter: printable, at most 128 characters, not starting with `-`. */
const fitsName = (s: string): boolean =>
	s.length <= 128 && !s.startsWith("-") && !/\p{Cc}/u.test(s);

/**
 * The core as RetroArch should get it: the installed file's full path, else the bare name, which
 * RetroArch looks up in its own cores folder.
 */
export const coreArg = (ra: RetroArch, core: string, env: Env): string => {
	const file = `${core}_libretro${env.platform === "win32" ? ".dll" : ".so"}`;
	const found = ra.coresDirs
		.map((d) => path.join(d, file))
		.find((p) => env.exists(p));
	return found && fitsName(found) ? found : core;
};

/** The launch for one ROM file: which manifest template, and its values. */
export const launchFor = (
	ra: RetroArch,
	core: string,
	rom: string,
	env: Env,
): LaunchSpec => {
	const args = [
		{ name: "core", value: coreArg(ra, core, env) },
		{ name: "rom", value: rom },
	];
	if (ra.via === "file") {
		return {
			kind: "exec",
			value: "retroarch",
			args: [{ name: "exe", value: ra.exe }, ...args],
		};
	}
	return {
		kind: "exec",
		value: ra.via === "flatpak" ? "retroarch-flatpak" : "retroarch-bin",
		args,
	};
};
