# punktfunk-plugin-libretro

An Art & Metadata source for the [punktfunk](https://git.unom.io/unom/punktfunk) host: box art from
[libretro-thumbnails](https://github.com/libretro-thumbnails) and developer, publisher, genres, release
year, players and ESRB rating from [libretro-database](https://github.com/libretro/libretro-database) for the
games [ROM Manager](https://git.unom.io/unom/punktfunk-plugin-rom-manager) lists. No key, no
account.

## Use

Install **Libretro** from the console's plugin store. It appears under **Library** → **Art &
Metadata**, ahead of search-based sources such as SteamGridDB, because it matches by the ROM's
exact No-Intro name and never guesses.

It fills only what a game is missing. Games it has no box art for get SteamGridDB's, when that is
installed too.

## How it matches

ROM Manager sends each ROM's `ids.libretro`: `<libretro system>/<No-Intro name>`, for example
`Nintendo - Super Nintendo Entertainment System/Chrono Trigger (USA)`. Box art is looked up down a
name ladder: the exact name, the base title with its own region, with USA, World, Europe and Japan,
then the bare title. Details use the exact name, then the region-tagged and bare base title.

Box art comes from the libretro-thumbnails repositories on GitHub, one per system. A game counts
as having none only while the source still serves a cover it has held for years: a source that
stopped answering leaves every game for the next round.

Folder-shaped platforms (PS3, Wii U, Vita, Xbox 360) have no libretro data. The database files are
kept for 30 days in the plugin's state folder. A network error leaves the game for the next round
instead of marking it as having nothing.

```sh
punktfunk-plugin-libretro lookup custom:3f9a0c1b2d4e   # what it finds for one game
punktfunk-plugin-libretro uninstall                    # remove everything it filled
```

## Develop

```sh
bun install
bun test
bunx tsc --noEmit
bunx biome check
```

Licensed MIT OR Apache-2.0.

## Use of AI

This project uses AI for writing code.
