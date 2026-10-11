# Punktfunk Sync — Playnite exporter

The Playnite side of [`@punktfunk/plugin-playnite`](../README.md): a minimal
[GenericPlugin](https://api.playnite.link/docs/tutorials/extensions/genericPlugins.html) that writes
your library to `punktfunk-library.json` whenever it changes. The Punktfunk plugin on the host reads
that file and reconciles it into the streaming library.

It exists because Playnite keeps its library database (LiteDB) open and locked while running, so the
only robust way to read the library — with correct install state, art paths and metadata — is from
*inside* Playnite. This plugin does exactly that and nothing else: no network, no settings, no UI.

## What it writes

On startup, on every `OnLibraryUpdated`, and (debounced) on any per-game add/update/remove, it writes:

```
%APPDATA%\Playnite\ExtensionsData\<plugin-guid>\punktfunk-library.json
```

Shape (kept in lockstep with `../contract/src/export.ts`):

```jsonc
{
  "schema": 1,
  "generatedAt": "2026-07-18T21:00:00Z",
  "playnite": { "version": "10.x", "mode": "Desktop", "exporterVersion": "0.7.0" },  // this extension, from 0.7.0
  "games": [
    {
      "id": "e3b0c442-98fc-1c14-9afb-4c8996fb9242",  // Playnite Guid = reconcile external_id
      "name": "Hollow Knight",
      "installed": true,
      "hidden": false,
      "source": "Steam",
      "platforms": ["PC (Windows)"],
      "cover": "C:\\Users\\me\\AppData\\Roaming\\Playnite\\library\\files\\ab\\cover.jpg",
      "background": null,
      "icon": null
    }
  ]
}
```

Art paths are **absolute** (resolved via `IPlayniteAPI.Database.GetFullFilePath`). Filtering
(installed-only, hidden, per-source) happens on the Punktfunk side, so the export is the full library.

You can also trigger a write by hand: Playnite **main menu → Punktfunk Sync → Export library to
Punktfunk now**.

## What's running (0.4.0)

Beside the library export, and on the same two drop points, it writes a much smaller document:

```
punktfunk-running.json
```
```jsonc
{
  "schema": 1,
  "generatedAt": "2026-08-20T21:00:00Z",   // re-stamped every 30s while anything is running
  "running": [
    { "id": "e3b0c442-98fc-1c14-9afb-4c8996fb9242", "pid": 4242 }  // pid 0 = Playnite has none
  ]
}
```

Written on Playnite's own `OnGameStarted` / `OnGameStopped` / `OnGameStartupCancelled` (never
debounced — a stop delayed is a streaming session delayed), seeded at startup from `Game.IsRunning`
so a restart mid-game converges, and **deleted** when Playnite closes.

It is a separate file rather than a field on each game because the library export is the whole
catalogue: rewriting a thousand games on every launch would be absurd, and the Punktfunk side
fingerprints that document to decide whether to reconcile at all.

Why it matters: the host otherwise recognises a running game by scanning for its install directory
or executable, and an emulated or manually added title has neither — so quitting it could never end
the streaming session. Playnite has always known; now it says so. The `generatedAt` heartbeat is the
proof that it is still there: a Playnite that was killed mid-game stops being believed instead of
pinning a session open, and the host falls back to scanning.

**Deleting on exit is deliberate.** An empty document would claim "nothing is running", and a game
Playnite launched keeps running perfectly well after Playnite closes — no document at all says "no
information", which is the only honest answer.

## Install (for users)

Grab the `.pext` from the [latest release](https://git.unom.io/unom/punktfunk-plugin-playnite/releases/latest),
double-click it — Playnite installs it like any add-on — and restart Playnite.

Every `v*` tag attaches a freshly built `punktfunk-sync.pext` (plus a `.sha256` sidecar) to its
release. The CI **artifact** on a branch build still exists, but it is for testing an unreleased
exporter — it is not where a user should be sent.

## Build

Targets .NET Framework 4.6.2 (Playnite's runtime). Thanks to
`Microsoft.NETFramework.ReferenceAssemblies` it builds with the plain .NET SDK on any OS — no Windows
or MSBuild needed:

```sh
dotnet build PunktfunkSync.csproj -c Release
# output: bin/Release/PunktfunkSync.dll + extension.yaml (PlayniteSDK.dll is provided by Playnite)
```

Package the `.pext` (a zip of the two files):

```sh
( cd bin/Release && zip -j ../../punktfunk-sync.pext extension.yaml PunktfunkSync.dll )
```
