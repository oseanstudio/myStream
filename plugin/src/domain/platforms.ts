// The console/platform registry (design §5) — shipped as data, operator-extensible via config. Each
// entry declares the file extensions that identify a ROM for that platform, the libretro-thumbnails
// system name used for box art (design §7), and the default emulator/core to launch it with.
//
// Extensions like `.iso` and `.bin` are shared across platforms — that ambiguity is resolved by the
// scanner's unit of work being a **ROM root** `(directory, platform)`: a `.iso` under a `gamecube`
// root is a GameCube disc, under a `ps2` root a PS2 disc. Extensions here are lowercase, dot-prefixed.

// The Platform TYPE is contract-owned (shared with the UI); this module owns the DATA.
import type { Platform } from "@rom-manager/contract";

export type { Platform };

/** The built-in platform set (~25 at launch). Arcade (MAME/FBNeo romset versioning) is deferred (D6). */
export const PLATFORMS: Platform[] = [
	// ── Nintendo ──────────────────────────────────────────────────────────────────────────────
	{
		id: "nes",
		name: "Nintendo Entertainment System",
		shortName: "NES",
		extensions: [".nes", ".unf", ".unif", ".fds"],
		libretroSystem: "Nintendo - Nintendo Entertainment System",
		defaultLaunch: { emulator: "retroarch", core: "mesen" },
	},
	{
		id: "snes",
		name: "Super Nintendo",
		shortName: "SNES",
		extensions: [".sfc", ".smc", ".bs"],
		libretroSystem: "Nintendo - Super Nintendo Entertainment System",
		defaultLaunch: { emulator: "retroarch", core: "snes9x" },
	},
	{
		id: "n64",
		name: "Nintendo 64",
		shortName: "N64",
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
		shortName: "Switch",
		extensions: [".nsp", ".xci", ".nca"],
		// libretro has no thumbnail set for Switch — no cover in v1.
		defaultLaunch: { emulator: "eden" },
		// A game folder holds `base/`, `update/` and `dlc/`: one title, booted from its base.
		folder: { markers: ["base/*.nsp", "base/*.xci"], launch: "marker" },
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
		shortName: "GBC",
		extensions: [".gbc"],
		libretroSystem: "Nintendo - Game Boy Color",
		defaultLaunch: { emulator: "retroarch", core: "gambatte" },
	},
	{
		id: "gba",
		name: "Game Boy Advance",
		shortName: "GBA",
		extensions: [".gba", ".srl"],
		libretroSystem: "Nintendo - Game Boy Advance",
		defaultLaunch: { emulator: "retroarch", core: "mgba" },
	},
	{
		id: "nds",
		name: "Nintendo DS",
		shortName: "DS",
		extensions: [".nds", ".dsi"],
		libretroSystem: "Nintendo - Nintendo DS",
		// The standalone emulator: RetroArch's melonDS core is built with an executable stack,
		// which the glibc in current Flatpak runtimes refuses to load.
		defaultLaunch: { emulator: "melonds" },
	},
	{
		id: "3ds",
		name: "Nintendo 3DS",
		shortName: "3DS",
		extensions: [".3ds", ".cci", ".cxi", ".cia"],
		libretroSystem: "Nintendo - Nintendo 3DS",
		defaultLaunch: { emulator: "azahar" },
	},
	// ── Sony ──────────────────────────────────────────────────────────────────────────────────
	{
		id: "ps1",
		name: "PlayStation",
		shortName: "PS1",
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
		shortName: "PS2",
		extensions: [".iso", ".chd", ".cso", ".gz", ".cue", ".bin", ".m3u"],
		libretroSystem: "Sony - PlayStation 2",
		defaultLaunch: { emulator: "pcsx2" },
		disc: true,
	},
	{
		id: "psp",
		name: "PlayStation Portable",
		shortName: "PSP",
		extensions: [".iso", ".cso", ".pbp", ".chd"],
		libretroSystem: "Sony - PlayStation Portable",
		defaultLaunch: { emulator: "ppsspp" },
		disc: true,
	},
	// ── Sega ──────────────────────────────────────────────────────────────────────────────────
	{
		id: "genesis",
		name: "Genesis / Mega Drive",
		shortName: "Genesis",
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
		shortName: "PC Engine",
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
		shortName: "Lynx",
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
	// ── Folder-shaped systems ─────────────────────────────────────────────────────────────────
	//
	// On these a title is a DIRECTORY, and the folder's name is the only human-readable name in it
	// (`Demon's Souls [BLES00932]/PS3_GAME/USRDIR/EBOOT.BIN`). See `Platform.folder` and the folder
	// pass in `scanner.ts`. Several are BOTH shapes at once — a Wii U library mixes unpacked game
	// folders with single-file `.wua` dumps — so `extensions` still applies alongside the markers.
	{
		id: "ps3",
		name: "PlayStation 3",
		shortName: "PS3",
		// Nothing single-file is launchable: a `.pkg` is an installer, and RPCS3 does not boot ISOs.
		extensions: [],
		defaultLaunch: { emulator: "rpcs3" },
		folder: {
			// A disc rip nests under PS3_GAME; an installed/HDD title has USRDIR at its own root.
			markers: [
				"PS3_GAME/USRDIR/EBOOT.BIN",
				"USRDIR/EBOOT.BIN",
				"PS3_GAME/USRDIR/*.self",
			],
			launch: "marker",
		},
	},
	{
		id: "ps4",
		name: "PlayStation 4",
		shortName: "PS4",
		// An extracted title is a CUSAxxxxx folder with its eboot.bin; a `.pkg` is an installer
		// shadPS4 no longer opens.
		extensions: [],
		defaultLaunch: { emulator: "shadps4" },
		folder: { markers: ["eboot.bin"], launch: "marker" },
	},
	{
		id: "model3",
		name: "Sega Model 3",
		shortName: "Model 3",
		// MAME-style ROM sets; a clone's parent set sits beside it.
		extensions: [".zip"],
		defaultLaunch: { emulator: "supermodel" },
	},
	{
		id: "wiiu",
		name: "Wii U",
		shortName: "Wii U",
		extensions: [".wua", ".wud", ".wux"],
		defaultLaunch: { emulator: "cemu" },
		folder: { markers: ["code/*.rpx"], launch: "marker" },
	},
	{
		id: "vita",
		name: "PlayStation Vita",
		shortName: "Vita",
		extensions: [".vpk"],
		defaultLaunch: { emulator: "vita3k" },
		folder: { markers: ["eboot.bin"], launch: "marker" },
	},
	{
		id: "xbox360",
		name: "Xbox 360",
		shortName: "Xbox 360",
		extensions: [".iso"],
		defaultLaunch: { emulator: "xenia-canary" },
		folder: { markers: ["default.xex", "*/default.xex"], launch: "marker" },
	},
	{
		id: "dos",
		name: "MS-DOS",
		shortName: "DOS",
		extensions: [],
		defaultLaunch: { emulator: "dosbox-staging" },
		folder: {
			// The per-game `.conf` that mounts and autoexecs it — the convention every curated DOS
			// collection follows. `minDepth: 1` keeps the ROM root itself from matching a stray conf.
			markers: ["dosbox*.conf", "*.conf"],
			launch: "marker",
			minDepth: 1,
			maxDepth: 2,
		},
	},
	{
		id: "scummvm",
		name: "ScummVM",
		shortName: "ScummVM",
		extensions: [],
		defaultLaunch: { emulator: "scummvm" },
		folder: {
			// No universal marker file exists, and none is needed: ScummVM detects the game from the
			// directory's contents. So "a subdirectory holding any file at all" IS the game — which
			// is exactly why `minDepth: 1` is load-bearing here (see FolderShape.minDepth).
			markers: ["*"],
			launch: "folder",
			minDepth: 1,
			maxDepth: 1,
		},
	},
	// ── Additional file-shaped systems ────────────────────────────────────────────────────────
	{
		id: "segacd",
		name: "Sega CD / Mega-CD",
		shortName: "Sega CD",
		extensions: [".cue", ".chd", ".iso", ".bin", ".ccd", ".m3u"],
		libretroSystem: "Sega - Mega-CD - Sega CD",
		defaultLaunch: { emulator: "retroarch", core: "genesis_plus_gx" },
		disc: true,
	},
	{
		id: "sega32x",
		name: "Sega 32X",
		shortName: "32X",
		extensions: [".32x", ".bin"],
		libretroSystem: "Sega - 32X",
		defaultLaunch: { emulator: "retroarch", core: "picodrive" },
	},
	{
		id: "3do",
		name: "3DO Interactive Multiplayer",
		shortName: "3DO",
		extensions: [".iso", ".cue", ".chd", ".bin", ".m3u"],
		libretroSystem: "The 3DO Company - 3DO",
		defaultLaunch: { emulator: "retroarch", core: "opera" },
		disc: true,
	},
	{
		id: "virtualboy",
		name: "Virtual Boy",
		shortName: "Virtual Boy",
		extensions: [".vb", ".vboy"],
		libretroSystem: "Nintendo - Virtual Boy",
		defaultLaunch: { emulator: "retroarch", core: "mednafen_vb" },
	},
	{
		id: "jaguar",
		name: "Atari Jaguar",
		shortName: "Jaguar",
		extensions: [".j64", ".jag", ".abs", ".cof", ".rom"],
		libretroSystem: "Atari - Jaguar",
		defaultLaunch: { emulator: "retroarch", core: "virtualjaguar" },
	},
	{
		id: "c64",
		name: "Commodore 64",
		shortName: "C64",
		extensions: [
			".d64",
			".d71",
			".d81",
			".t64",
			".tap",
			".prg",
			".crt",
			".g64",
		],
		libretroSystem: "Commodore - 64",
		defaultLaunch: { emulator: "retroarch", core: "vice_x64" },
	},
	{
		id: "amiga",
		name: "Commodore Amiga",
		shortName: "Amiga",
		extensions: [
			".adf",
			".adz",
			".dms",
			".ipf",
			".lha",
			".hdf",
			".hdz",
			".uae",
		],
		libretroSystem: "Commodore - Amiga",
		defaultLaunch: { emulator: "retroarch", core: "puae" },
	},
	{
		id: "msx",
		name: "MSX",
		extensions: [".rom", ".mx1", ".mx2", ".dsk", ".cas", ".ri", ".col"],
		libretroSystem: "Microsoft - MSX",
		defaultLaunch: { emulator: "retroarch", core: "bluemsx" },
	},
	{
		id: "zxspectrum",
		name: "Sinclair ZX Spectrum",
		shortName: "ZX Spectrum",
		extensions: [".tzx", ".tap", ".z80", ".sna", ".szx", ".dsk"],
		libretroSystem: "Sinclair - ZX Spectrum",
		defaultLaunch: { emulator: "retroarch", core: "fuse" },
	},
];

const BY_ID = new Map(PLATFORMS.map((p) => [p.id, p]));

/** Look up a built-in platform by id. */
export const platformById = (id: string): Platform | undefined => BY_ID.get(id);

/** Merge the built-in registry with operator-defined platforms (config `platforms[]` override by id). */
export const resolvePlatforms = (
	overrides?: ReadonlyArray<Platform>,
): Map<string, Platform> => {
	const merged = new Map(BY_ID);
	for (const p of overrides ?? []) merged.set(p.id, p);
	return merged;
};
