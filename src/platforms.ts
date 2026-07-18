// The console/platform registry (design §5) — shipped as data, operator-extensible via config. Each
// entry declares the file extensions that identify a ROM for that platform, the libretro-thumbnails
// system name used for box art (design §7), and the default emulator/core to launch it with.
//
// Extensions like `.iso` and `.bin` are shared across platforms — that ambiguity is resolved by the
// scanner's unit of work being a **ROM root** `(directory, platform)`: a `.iso` under a `gamecube`
// root is a GameCube disc, under a `ps2` root a PS2 disc. Extensions here are lowercase, dot-prefixed.

import type { DefaultLaunch } from "./emulators.js";

export interface Platform {
	/** Stable kebab-case id — the first segment of every `external_id` (`snes/Chrono Trigger.sfc`). */
	id: string;
	/** Human-readable name (console nav, UI). */
	name: string;
	/** Lowercase, dot-prefixed extensions that mark a file as this platform's ROM. */
	extensions: string[];
	/**
	 * The libretro-thumbnails system directory name (design §7) — the box-art source key. `undefined`
	 * for platforms libretro has no thumbnail set for (Switch, Xbox), which simply get no cover in v1.
	 */
	libretroSystem?: string;
	/** Default emulator + core for this platform (operator-overridable per platform / per game). */
	defaultLaunch: DefaultLaunch;
	/**
	 * Disc-based platform: `.cue`/`.gdi`/`.m3u` folding applies and loose `.bin` track files are
	 * hidden behind their sheet (design §5, M2). Cartridge platforms leave this false.
	 */
	disc?: boolean;
}

/** The built-in platform set (~25 at launch). Arcade (MAME/FBNeo romset versioning) is deferred (D6). */
export const PLATFORMS: Platform[] = [
	// ── Nintendo ──────────────────────────────────────────────────────────────────────────────
	{
		id: "nes",
		name: "Nintendo Entertainment System",
		extensions: [".nes", ".unf", ".unif", ".fds"],
		libretroSystem: "Nintendo - Nintendo Entertainment System",
		defaultLaunch: { emulator: "retroarch", core: "mesen" },
	},
	{
		id: "snes",
		name: "Super Nintendo",
		extensions: [".sfc", ".smc", ".bs"],
		libretroSystem: "Nintendo - Super Nintendo Entertainment System",
		defaultLaunch: { emulator: "retroarch", core: "snes9x" },
	},
	{
		id: "n64",
		name: "Nintendo 64",
		extensions: [".n64", ".z64", ".v64"],
		libretroSystem: "Nintendo - Nintendo 64",
		defaultLaunch: { emulator: "retroarch", core: "mupen64plus_next" },
	},
	{
		id: "gamecube",
		name: "GameCube",
		extensions: [".iso", ".rvz", ".gcm", ".gcz", ".ciso"],
		libretroSystem: "Nintendo - GameCube",
		defaultLaunch: { emulator: "dolphin" },
		disc: true,
	},
	{
		id: "wii",
		name: "Wii",
		extensions: [".iso", ".rvz", ".wbfs", ".wad", ".gcz", ".ciso"],
		libretroSystem: "Nintendo - Wii",
		defaultLaunch: { emulator: "dolphin" },
		disc: true,
	},
	{
		id: "switch",
		name: "Nintendo Switch",
		extensions: [".nsp", ".xci", ".nca"],
		// libretro has no thumbnail set for Switch — no cover in v1.
		defaultLaunch: { emulator: "ryujinx" },
	},
	{
		id: "gb",
		name: "Game Boy",
		extensions: [".gb"],
		libretroSystem: "Nintendo - Game Boy",
		defaultLaunch: { emulator: "retroarch", core: "gambatte" },
	},
	{
		id: "gbc",
		name: "Game Boy Color",
		extensions: [".gbc"],
		libretroSystem: "Nintendo - Game Boy Color",
		defaultLaunch: { emulator: "retroarch", core: "gambatte" },
	},
	{
		id: "gba",
		name: "Game Boy Advance",
		extensions: [".gba", ".srl"],
		libretroSystem: "Nintendo - Game Boy Advance",
		defaultLaunch: { emulator: "retroarch", core: "mgba" },
	},
	{
		id: "nds",
		name: "Nintendo DS",
		extensions: [".nds", ".dsi"],
		libretroSystem: "Nintendo - Nintendo DS",
		defaultLaunch: { emulator: "retroarch", core: "melonds" },
	},
	{
		id: "3ds",
		name: "Nintendo 3DS",
		extensions: [".3ds", ".cci", ".cxi", ".cia"],
		libretroSystem: "Nintendo - Nintendo 3DS",
		defaultLaunch: { emulator: "azahar" },
	},
	// ── Sony ──────────────────────────────────────────────────────────────────────────────────
	{
		id: "ps1",
		name: "PlayStation",
		extensions: [
			".cue",
			".bin",
			".img",
			".pbp",
			".chd",
			".ecm",
			".m3u",
			".iso",
		],
		libretroSystem: "Sony - PlayStation",
		defaultLaunch: { emulator: "duckstation" },
		disc: true,
	},
	{
		id: "ps2",
		name: "PlayStation 2",
		extensions: [".iso", ".chd", ".cso", ".gz", ".cue", ".bin", ".m3u"],
		libretroSystem: "Sony - PlayStation 2",
		defaultLaunch: { emulator: "pcsx2" },
		disc: true,
	},
	{
		id: "psp",
		name: "PlayStation Portable",
		extensions: [".iso", ".cso", ".pbp", ".chd"],
		libretroSystem: "Sony - PlayStation Portable",
		defaultLaunch: { emulator: "ppsspp" },
		disc: true,
	},
	// ── Sega ──────────────────────────────────────────────────────────────────────────────────
	{
		id: "genesis",
		name: "Genesis / Mega Drive",
		extensions: [".md", ".gen", ".smd", ".bin", ".sgd"],
		libretroSystem: "Sega - Mega Drive - Genesis",
		defaultLaunch: { emulator: "retroarch", core: "genesis_plus_gx" },
	},
	{
		id: "sms",
		name: "Master System",
		extensions: [".sms"],
		libretroSystem: "Sega - Master System - Mark III",
		defaultLaunch: { emulator: "retroarch", core: "genesis_plus_gx" },
	},
	{
		id: "gamegear",
		name: "Game Gear",
		extensions: [".gg"],
		libretroSystem: "Sega - Game Gear",
		defaultLaunch: { emulator: "retroarch", core: "genesis_plus_gx" },
	},
	{
		id: "saturn",
		name: "Saturn",
		extensions: [".cue", ".bin", ".chd", ".ccd", ".mds", ".m3u", ".iso"],
		libretroSystem: "Sega - Saturn",
		defaultLaunch: { emulator: "retroarch", core: "mednafen_saturn" },
		disc: true,
	},
	{
		id: "dreamcast",
		name: "Dreamcast",
		extensions: [".gdi", ".cdi", ".chd", ".cue", ".m3u"],
		libretroSystem: "Sega - Dreamcast",
		defaultLaunch: { emulator: "flycast" },
		disc: true,
	},
	// ── Other ─────────────────────────────────────────────────────────────────────────────────
	{
		id: "pcengine",
		name: "PC Engine / TurboGrafx-16",
		extensions: [".pce", ".sgx", ".cue", ".chd", ".ccd", ".m3u"],
		libretroSystem: "NEC - PC Engine - TurboGrafx 16",
		defaultLaunch: { emulator: "retroarch", core: "mednafen_pce" },
		disc: true,
	},
	{
		id: "ngp",
		name: "Neo Geo Pocket",
		extensions: [".ngp", ".ngc"],
		libretroSystem: "SNK - Neo Geo Pocket Color",
		defaultLaunch: { emulator: "retroarch", core: "mednafen_ngp" },
	},
	{
		id: "wonderswan",
		name: "WonderSwan",
		extensions: [".ws", ".wsc"],
		libretroSystem: "Bandai - WonderSwan Color",
		defaultLaunch: { emulator: "retroarch", core: "mednafen_wswan" },
	},
	{
		id: "lynx",
		name: "Atari Lynx",
		extensions: [".lnx"],
		libretroSystem: "Atari - Lynx",
		defaultLaunch: { emulator: "retroarch", core: "mednafen_lynx" },
	},
	{
		id: "atari2600",
		name: "Atari 2600",
		extensions: [".a26"],
		libretroSystem: "Atari - 2600",
		defaultLaunch: { emulator: "retroarch", core: "stella" },
	},
	{
		id: "atari7800",
		name: "Atari 7800",
		extensions: [".a78"],
		libretroSystem: "Atari - 7800",
		defaultLaunch: { emulator: "retroarch", core: "prosystem" },
	},
	{
		id: "xbox",
		name: "Xbox",
		extensions: [".iso", ".xbe"],
		// No libretro thumbnail set — no cover in v1.
		defaultLaunch: { emulator: "xemu" },
		disc: true,
	},
];

const BY_ID = new Map(PLATFORMS.map((p) => [p.id, p]));

/** Look up a built-in platform by id. */
export const platformById = (id: string): Platform | undefined => BY_ID.get(id);

/** Merge the built-in registry with operator-defined platforms (config `platforms[]` override by id). */
export const resolvePlatforms = (
	overrides?: Platform[],
): Map<string, Platform> => {
	const merged = new Map(BY_ID);
	for (const p of overrides ?? []) merged.set(p.id, p);
	return merged;
};
