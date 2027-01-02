# punktfunk-plugin-hydra

A [punktfunk](https://git.unom.io/unom/punktfunk) host plugin that adds your
[Hydra Launcher](https://hydralauncher.gg) games to the host's library, with Hydra's covers.
Games start through Hydra, so its Wine/Proton prefix, launch options, playtime and achievements
apply exactly as when you click **Play** in Hydra.

Works with Hydra 5 ("Hydra Neo") and Hydra 4, and needs host 0.49 or later.

## What gets listed

- Every game in Hydra's library that Hydra can start: a PC game with its executable set, or a
  Classics game with a ROM.
- Every game Hydra is downloading, marked as not installed.
- A **Hydra** tile that opens Hydra's window, and a **Hydra Big Picture** tile that opens its
  controller interface. Either can be switched off in the settings.

Hydra also finds the games Steam installed. They are listed too; switch off **Include games Steam
installed** when the Steam plugin already shows them.

Covers are the ones Hydra shows, a picture you picked yourself included. The description,
developer, year, genres and age ratings (ESRB, PEGI, USK) come from the store pages Hydra has shown,
so a game gets them once you have opened its page in Hydra.

Left out are games you hid in Hydra, and games you only added to its library with no download: the
host has nothing to start or wait for.

## Downloads

Hydra picks the download source and runs the download; nothing outside Hydra can start one.
What the host gets:

- Hydra's downloads in the console's **Downloads** list, with progress, speed and time left.
  Extracting shows as installing.
- A player who starts a game Hydra is still downloading waits on the launch screen until Hydra
  is done, then the game starts.
- Anything Hydra isn't downloading right now gets a sentence saying what to do in Hydra: pick a
  download, resume it, retry it, or choose the game's executable. Pause, cancel and remove stay
  in Hydra too.
- When Hydra isn't running, its downloads read as paused.

## Setup

Hydra 5 keeps its data in a folder of its own, `hydralauncher-native`, and leaves Hydra 4's
`hydralauncher` as it was. The plugin reads the one Hydra wrote last, so an update to Hydra 5, or a
step back to Hydra 4, needs no change here.

**Linux:** nothing to set. Both folders in `~/.config` and the Hydra 4 snap's are found by
themselves. Games open through the `hydralauncher://` link; an AppImage needs to be integrated
(Gear Lever, AppImageLauncher) so the link and the Big Picture tile reach it. Where Hydra 4's
package is still installed beside Hydra 5's, the link belongs to Hydra 4, so games start through
`hydra-neo` itself.

**Windows:** nothing to set. The manifest names both `hydra-db` folders in `%APPDATA%` by their own
files, so the host opens them for the plugin.

Elsewhere, set **Hydra data folder** to the folder holding `hydra-db`.

## Develop

```sh
bun install
bun test
bunx tsc --noEmit
bunx biome check
bun src/cli.ts scan --preview   # what a sync would send
```

The plugin reads Hydra's LevelDB itself (`src/leveldb.ts`), without taking Hydra's lock, so it
works while Hydra runs. `test/fixtures/hydra-db` was written by classic-level, Hydra 4's own
store; `test/fixtures/make-db.mjs` writes it again. Hydra 5 writes the same format.

Licensed MIT OR Apache-2.0.

## Use of AI

This project uses AI for writing code.
