# punktfunk-plugin-romm

> **Retired 2026-09-27.** RomM is now a source inside
> [ROM Manager](https://git.unom.io/unom/punktfunk-plugin-rom-manager) (0.8.0 and later):
> **Sources → RomM servers**. It lists every system an emulator on the host plays, not only
> RetroArch's, and keeps a downloaded game playable when the server is away. This plugin is no
> longer in the plugin store; an installed copy keeps running until ROM Manager takes over.

A [punktfunk](https://git.unom.io/unom/punktfunk) host plugin that adds the games on a
[RomM](https://romm.app) server to the host's library, with RomM's covers and details, and plays
them with [RetroArch](https://www.retroarch.com) on the host. A game downloads on its first launch
and stays in your download folder after that.

Needs RomM 5.x and host 0.41 or later, which holds a launch while a plugin prepares it.

## Use

1. Install **RomM** from the console's plugin store.
2. In RomM: **Settings** → **Client API Tokens** → create a token with the `roms.read` and
   `platforms.read` scopes.
3. In the console: **Library** → **Game sources** → RomM's settings:
   - **Server address**: your RomM's address, like `https://romm.example.lan`;
   - **Client API token**: the token from step 2;
   - **Download folder**: where games are kept. Saving allows the plugin to write there;
   - **RetroArch folder**: the folder holding `retroarch.exe`. Needed on Windows; on Linux,
     RetroArch on `PATH` or the `org.libretro.RetroArch` Flatpak is found by itself.

Every ROM on a platform a RetroArch core plays appears in the library. Install the cores in
RetroArch (**Online Updater** → **Core Downloader**); a core RetroArch doesn't have fails at
launch.

## Launching

- The first launch downloads the game into `<download folder>/<platform>/<RomM id>/` while the
  host holds the launch, for up to two minutes. A larger game keeps downloading in the background;
  launch it again once it's done.
- Only the game's own files download, not the manuals, patches or soundtracks RomM keeps beside it.
  A disc set without a playlist gets an `.m3u`, so RetroArch can change discs.
- A Flatpak RetroArch must be allowed to read the download folder (Flatseal, or
  `flatpak override --user --filesystem=<folder> org.libretro.RetroArch`).
- Downloaded games stay until you delete them from the download folder.

| Platforms | Core |
|---|---|
| NES, Famicom Disk System | Mesen |
| SNES | Snes9x |
| Nintendo 64 | Mupen64Plus-Next |
| Game Boy, Game Boy Color | Gambatte |
| Game Boy Advance | mGBA |
| Nintendo DS | melonDS |
| GameCube, Wii | Dolphin |
| Mega Drive, Master System, Game Gear, Mega-CD, SG-1000 | Genesis Plus GX |
| 32X | PicoDrive |
| Saturn | Beetle Saturn |
| Dreamcast | Flycast |
| PlayStation | SwanStation |
| PSP | PPSSPP |
| PC Engine, PC Engine CD, SuperGrafx, PC-FX | Beetle PCE, SuperGrafx, PC-FX |
| Neo Geo Pocket, WonderSwan, Lynx, Virtual Boy | Beetle NGP, WonderSwan, Lynx, VB |
| Atari 2600, 5200, 7800, Jaguar | Stella, a5200, ProSystem, Virtual Jaguar |
| ColecoVision, Vectrex, Pokémon mini, 3DO | Gearcoleco, vecx, PokeMini, Opera |
| Arcade, Neo Geo AES/MVS | FinalBurn Neo |
| C64, Amiga, MSX, ZX Spectrum, DOS | VICE, PUAE, blueMSX, Fuse, DOSBox Pure |

## Develop

```sh
bun install
bun test
bunx tsc --noEmit
bunx biome check
bun src/cli.ts scan --preview   # what a sync would send, with the settings filled in
```

Licensed MIT OR Apache-2.0.

## Use of AI

This project uses AI for writing code.
