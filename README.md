# punktfunk-plugin-steamgriddb

An Art & Metadata source for the [punktfunk](https://git.unom.io/unom/punktfunk) host: covers,
heroes and logos from [SteamGridDB](https://www.steamgriddb.com) for every game in the library,
whichever plugin lists it.

## Use

1. Install **SteamGridDB** from the console's plugin store.
2. Get a free API key: sign in on steamgriddb.com, then **Preferences** → **API**.
3. **Library** → **Art & Metadata** → SteamGridDB's settings → paste the key.

It fills only what a game is missing. Tick **Use for every game** to let its art replace the art a
game already has. On a game's page, **Media** → **Choose…** lists every image SteamGridDB has for
that slot, and **Wrong game?** searches when it matched the wrong title.

## How it matches

1. the game you picked with **Wrong game?**;
2. a SteamGridDB id its plugin sent (`ids.sgdb`, which ROM Manager sends for covers picked there);
3. a Steam appid (`ids.steam`, or a `steam:<appid>` entry);
4. a title search: the same name first, then the entry's release year, then the first hit.

Static images only, nothing marked NSFW or humor. A refused key stops the round and the console
says so; a rate limit pauses it and retries after the time SteamGridDB asks for.

```sh
punktfunk-plugin-steamgriddb lookup steam:1145360   # what it finds for one game
punktfunk-plugin-steamgriddb uninstall              # remove everything it filled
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
