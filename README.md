# punktfunk-plugin-igdb

An Art & Metadata source for the [punktfunk](https://git.unom.io/unom/punktfunk) host: description,
developer, publisher, release year, genres, local player count and
age ratings (PEGI, ESRB, USK) from [IGDB](https://www.igdb.com)
for every game in the library, whichever plugin lists it. It also offers a cover and a hero image.

## Use

1. Install **IGDB** from the console's plugin store.
2. IGDB signs in through Twitch. On [dev.twitch.tv/console](https://dev.twitch.tv/console),
   register an application (any name, OAuth redirect `http://localhost`, category **Application
   Integration**), then copy its **Client ID** and create a **Client secret**.
3. **Library** → **Art & Metadata** → IGDB's settings → paste both.

It fills only what a game is missing. Order it below SteamGridDB if you want SteamGridDB's covers
first. On a game's page, **Wrong game?** searches IGDB when it matched the wrong title.

## How it matches

1. the game you picked with **Wrong game?**;
2. the game's store id: Steam appid, GOG product id, then Epic id;
3. a title search over base games (no editions): the same name first, then the entry's release
   year, then the first hit.

The player count is the most people one screen takes, offline multiplayer or couch co-op. A game
IGDB lists without either gets none. A refused client ID or secret stops the round and the console
says so; a rate limit pauses it and retries after the time IGDB asks for.

```sh
punktfunk-plugin-igdb lookup steam:1145360   # what it finds for one game
punktfunk-plugin-igdb uninstall              # remove everything it filled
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
