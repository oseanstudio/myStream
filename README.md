# punktfunk-plugin-rockstar

A [punktfunk](https://git.unom.io/unom/punktfunk) host plugin that adds the games the
[Rockstar Games Launcher](https://www.rockstargames.com/downloads) installed to the host's library,
launched through the launcher. Windows only.

Needs a host that knows the `rockstar` launch kind. An older host lists the games but can't start
them.

## Use

Install **Rockstar Games** from the console's plugin store. There's nothing to set up: it reads the
uninstall entries the launcher writes for each game, wherever the game is installed.

## How it works

- Each game's uninstall entry ends in `-uninstall=<title id>` (`gta5`, `rdr2`). A tile names only
  that id. The host finds the launcher and the game's folder in the same entries, then runs
  `Launcher.exe -launchTitleInFolder "<folder>"`, as Playnite does.
- Only the titles Playnite knows are listed, with their names and exes. A new Rockstar title needs a
  plugin release.
- The launcher must be installed and signed in.

Covers come from an Art & Metadata source such as SteamGridDB or IGDB.

## Develop

```sh
bun install
bun test
bunx tsc --noEmit
bunx biome check
bun src/cli.ts scan --preview   # what a sync would send, on a Windows host
```

Licensed MIT OR Apache-2.0.

## Use of AI

This project uses AI for writing code.
