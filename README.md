# @punktfunk/plugin-rom-manager

A [Punktfunk](https://git.unom.io/unom/punktfunk) plugin that scans your ROM folders, maps them to
emulators, and reconciles everything into the host game library — so your retro games appear
automatically in the Punktfunk web console, native clients, and Moonlight `/applist`, each
launchable. Covers and details come from the host's Art & Metadata sources ([below](#box-art-and-details)).
It ships a web UI that lives **inside the Punktfunk console** (no second password, no second port).

Think of it as [Steam ROM Manager](https://github.com/SteamGridDB/steam-rom-manager) for Punktfunk.

---

## Requirements

- A Punktfunk host (Linux or Windows) with the **scripting runner** (`punktfunk-scripting`) enabled.
- [Bun](https://bun.sh) (the runner is Bun).
- `@punktfunk/host` **≥ 0.1.2** + `@punktfunk/plugin-kit` **≥ 0.1.1** — it provides the plugin-UI surface (`servePluginUi`) and discovers
  scoped `@punktfunk/plugin-*` packages.

## Install

The plugin is scoped under `@punktfunk`, so one bunfig line points that scope at the Punktfunk registry
while everything else (like `effect`) resolves from npm — no bundling, and `@punktfunk/host` + `effect`
are shared across all your plugins:

```sh
mkdir -p "$(punktfunk config-dir)/plugins" && cd "$(punktfunk config-dir)/plugins"
cat > bunfig.toml <<'EOF'
[install.scopes]
"@punktfunk" = "https://git.unom.io/api/packages/unom/npm/"
EOF
bun add @punktfunk/plugin-rom-manager

# then enable the runner (opt-in):
systemctl --user enable --now punktfunk-scripting          # Linux
Enable-ScheduledTask PunktfunkScripting                    # Windows
```

Open the Punktfunk console — a **ROM Manager** entry appears in the nav. That's it.

> **Headless / host-only boxes** without the console can just drop a `config.json` (below) and use
> the CLI — the sync engine is fully functional from the file alone.

## Quick start (config file)

The plugin owns `<config_dir>/plugin-state/rom-manager/config.json`. A minimal example:

```jsonc
{
  "roots": [
    { "dir": "/mnt/roms/snes", "platform": "snes" },
    { "dir": "/mnt/roms/ps1",  "platform": "ps1", "excludes": ["*.sav", "bios/**"] }
  ]
}
```

Only the keys you author are stored — defaults live in the schema (`contract/src/config.ts`) and are
never baked into your file. Then, from the plugin dir:

```sh
bunx punktfunk-plugin-rom-manager scan       # what the scanner finds
bunx punktfunk-plugin-rom-manager detect     # which emulators are installed
bunx punktfunk-plugin-rom-manager preview    # the desired library (no host write)
bunx punktfunk-plugin-rom-manager sync       # reconcile into the live library
```

## RomM servers

A [RomM](https://github.com/rommapp/romm) library is a source beside the local folders: every
game on the server whose system an emulator here plays is listed, with RomM's name, details and
cover, and marked "Not installed" with its size until its files are in the source's download
folder. Start it from a client and its cover shows the download, with speed and time left, until
the game starts; or install, pause, cancel and remove it from the game's page in the console. A
download that stops resumes where it left off, and a complete game plays without the server.
Removing a game deletes only what ROM Manager downloaded for it; its saves stay.

A game this host already has on disk, the same file or folder under one of its own ROM folders,
is listed once and plays from there: nothing is downloaded, and its saves and BIOS still follow
the server's copy.

When the host can reach the server's library itself, on a local drive or a mounted share, name
that folder (the one holding RomM's platform folders, `…/roms`) as the server's **library on this
host**. Every game RomM lists there then plays in place, with no ROM folder per platform; a game
one folder deeper (`wiiu/roms/Base Games/<game>`) is found by its own name. The folder adds no
games RomM doesn't list: an update or a DLC folder beside the games stays out. Allow ROM Manager
to read it when the host asks. A ROM folder you add yourself wins where the two overlap.

In **Sources → RomM servers** add the address, a client API token (RomM: Settings → Client API
Tokens, with the `roms.read` and `platforms.read` scopes; add `assets.read`, `assets.write` and
`firmware.read` for saves and BIOS), the library folder if this host has
one, and a download folder, then allow ROM Manager to write to that folder when the host asks. In
the config file:

```jsonc
"sources": [
  { "kind": "romm", "url": "https://romm.example.lan", "token": "rmm_…",
    "libraryFolder": "/mnt/games/roms", "downloadFolder": "/mnt/games/romm" }
]
```

**BIOS** comes from the server too. Before every launch the host makes the emulator ready: its
first-run questions answered (the PCSX2 and DuckStation setup wizards, Dolphin's statistics
question, Cemu's getting-started dialog, RPCS3's welcome box), and the platform's firmware
(RomM → platform → Firmware) in place — copied into PCSX2's or DuckStation's `bios/`, or a
`PS3UPDAT.PUP` installed by RPCS3 itself. Nothing to allow and nothing to copy by hand. Needs a
host with `POST /emulators/{id}/prepare`; an older one launches as before.

**Saves** follow the game (`"saves": true` per server, the default). Before a launch, a save the
server has newer replaces the local one (the local copy is kept beside it as `.bak`); when the
game exits, what the session changed goes up. Both directions are a three-way call against the
copy the last sync agreed on: a save changed here *and* on the server stays as it is here and is
named in the host log, never overwritten. Synced today: RetroArch, PCSX2, DuckStation, PPSSPP,
Dolphin, mGBA, melonDS, RPCS3, Cemu, Vita3K, Xenia Canary; a shared memory card (PCSX2
`Mcd00N.ps2`, DuckStation `shared_card_N.mcd`, Dolphin `Card A.raw`) holds every game's data and
stays on the host. Save states are not synced.

Xenia keeps a save per profile and title (`content/<XUID>/<TitleID>`), and the profile is
title `FFFE07D1`. It goes up with the game, so a host that has never run Xenia gets the profile
to sign in with and the saves that belong to it. A title's DLC and updates stay where they are.

Titles are keyed `romm/<server>/<id>`, so a per-game override applies to them like to any
other. A system no emulator here plays, or a game RomM has lost from its disk, shows up in the
sync report rather than in the library.

## Box art and details

Covers and details come from the host's **Art & Metadata** sources, not from this plugin. Install
them from the console's plugin store:

| Source | Key? | What it adds |
|---|---|---|
| **Libretro** | no | Box art from [libretro-thumbnails](https://thumbnails.libretro.com); developer, publisher, genres, year and players from libretro-database |
| **SteamGridDB** | yes | Covers, heroes and logos, for ROMs and every other game in the library |

Each entry carries the ids they match on: `ids.libretro` (`<libretro system>/<No-Intro name>`) for
every platform libretro knows, and `ids.sgdb` for a SteamGridDB game you picked here before 0.7.0.
Pick a game's cover on its page in the console: **Media** → **Choose…**. A portrait URL in a
game's `art` override stays that entry's own cover.

## Platforms & emulators

~25 built-in platforms (NES, SNES, N64, GameCube, Wii, Switch, GB/GBC/GBA, NDS, 3DS, PS1/2/PSP,
Genesis, Master System, Game Gear, Saturn, Dreamcast, PC Engine, Neo Geo Pocket, WonderSwan, Lynx,
Atari 2600/7800, Xbox). Arcade (MAME/FBNeo romset versioning) is intentionally out of scope.

Emulators are detected best-effort (PATH → Flatpak → known install paths): RetroArch (+ cores),
Dolphin, PCSX2, DuckStation, PPSSPP, mGBA, melonDS, Flycast, xemu, plus Azahar/Ryujinx. Any platform's
emulator, core, and args are overridable per-platform and per-game (config or UI). Missing an
emulator? Add a `custom-*` template.

Disc games are folded so a set is **one entry**: `.m3u` playlists absorb their discs, `.cue`/`.gdi`
sheets hide their tracks, `.chd` stands alone.

### Windows: emulators inside your user profile

The plugin runner is `NT AUTHORITY\LocalService`, which holds no permission anywhere under
`C:\Users\<you>`. An emulator installed there — anything under `%APPDATA%` or `%LOCALAPPDATA%`,
which is where Ryujinx, Azahar, RPCS3, Cemu, Vita3K and Xenia typically land — is therefore
invisible to detection, and looks exactly like one that is not installed.

Detection probes every real profile, so the path is found; reading it needs one grant:

```powershell
icacls "C:\Users\<you>\AppData\Roaming\Ryujinx" /grant "*S-1-5-19:(OI)(CI)(RX)"
```

The Emulators page lists any path in this state under **Found, but not readable**, with the exact
command to copy — you should not have to work out the SID. The grant covers that directory only;
the rest of your profile stays closed, because Windows skips the permission check on the parent
directories it passes through.

## The UI

`servePluginUi` serves the SPA on a loopback ephemeral port behind a per-boot secret and registers it
with the host; the console reverse-proxies it and gates it with your existing console sign-in. Five
pages: **Overview** (health, stats, live sync activity), **Library** (scan preview with covers
+ include toggles), **Sources** (ROM roots), **Emulators** (detection + per-platform overrides),
**Settings** (sync, file paths). The console surface is the only UI — the old standalone
password server was removed in 0.3.0 (headless boxes drive the plugin via the CLI).

## Security

- **ROM filenames are untrusted input** that ends up in a `sh -c` / `cmd.exe /c` string run as the host
  user. Every path goes through strict per-OS quoting (`src/quote.ts`); on Windows, names containing
  `cmd.exe` metacharacters (`" % ! ^ & | < >`) are refused rather than risk injection.
- `config.json` lives in the hardened `<config_dir>`; the plugin refuses a group/world-writable one.
- No outbound requests of its own since 0.7.0: art and details come from the Art & Metadata sources. No telemetry.

## Development — this repo is the plugin blueprint

rom-manager is the reference consumer of
[`@punktfunk/plugin-kit`](https://git.unom.io/unom/punktfunk/src/branch/main/plugin-kit) — copy this
repo's structure to start a new plugin. Three bun workspaces:

| Workspace | What it is |
|---|---|
| `contract/` | **The single source of truth**: Effect Schemas for the config (raw↔resolved in one schema), domain DTOs, the `HttpApi` contract, API errors. Never published — bundled into the plugin, imported source-level by the UI. No hand-mirrored types anywhere. |
| `plugin/` | The published package. `src/domain` is the pure, injectable, unit-tested core; `src/services` wires them into the kit (ConfigService, CacheStore, SyncEngine, ProviderClient, HttpApi handlers + SSE); `src/index.ts` is the `definePluginKit` entry (async at the runner boundary, Effect inside). |
| `ui/` | The SPA: React 19 + `@unom/ui` + `@unom/app-ui` + the kit's `/react` helpers + `/theme.css`, with an Effect-native data layer (`AtomHttpApi` atoms derived from the contract). Builds into `plugin/dist/ui`. |

```sh
bun install                   # one workspace install (Gitea registry for @punktfunk/@unom scopes)
bun test                      # domain + service tests (plugin/)
bun run typecheck             # contract → plugin → ui
bun run build                 # backend bundle + SPA → plugin/dist

cd ui && bun run dev          # UI with ZERO host running (in-browser mock layer + scenarios)
bun run storybook             # the UI workbench on the same fixtures (port 6013)
bun run screenshots           # build Storybook, then shoot every story in both themes
cd plugin && bun run dev      # auth-free dev API on :5885 …
cd ui && bun run dev:live     # … and the UI proxied against it
```

### The UI workbench

`bun run storybook` is where the UI is designed and reviewed. Every story renders the **real**
component or page against the same in-browser mock transport the dev loop uses — no host, no
network, no fixtures duplicated per story.

| | |
|---|---|
| **Foundations/** | Tokens and primitives on one page, read live off the DOM. The palette is the console's (`@punktfunk/plugin-kit/theme.css`), not `@unom/ui`'s own — check a colour here before using it. |
| **Components/** | `Gate` (the one loading/error convention), `SaveBar`, and the two editor dialogs, each in its interesting states. |
| **Pages/** | The five pages, one story per fixture scenario. |
| **Shell/App** | The whole plugin inside `PluginShell`, as the console embeds it. |

Two toolbar controls change what every story shows without editing it: **Theme** (dark/light — the
console pins dark, but the light half of the palette is real and nothing else exercises it) and
**Scenario** (`healthy` / `firstRun` / `syncing` / `errors`, overriding the story's own default).
The **Viewport** control carries the widths that actually exist in the field — the plugin is an
iframe inside the console, so its viewport is the console's content column, never the window.

`bun run screenshots` writes `ui/screenshots/<theme>/<story-id>.png` for every story. Shoot it
before a UI change and after: the diff is the review. Both the stories and the shots are fully
offline — fixture cover art is inline SVG precisely so a missing network cannot masquerade as a
visual regression. CI builds Storybook on every push, so a story that stops rendering fails there.

Requires `@punktfunk/host` ≥ 0.1.2 and `@punktfunk/plugin-kit` ≥ 0.1.1 at runtime (shared with the
runner, not bundled). `@unom/*` + `@effect/atom-react` are build-time only — the SPA ships as static
assets, so the published plugin carries no UI runtime dependencies.

## License

MIT OR Apache-2.0.
