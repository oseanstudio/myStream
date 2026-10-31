# punktfunk-plugin-ea

A [punktfunk](https://git.unom.io/unom/punktfunk) host plugin that adds the games the
[EA app](https://www.ea.com/ea-app) installed to the host's library, launched through the EA app.
Windows only.

Needs a host that knows the `ea` launch kind. An older host lists the games but can't start them.

## Use

Install **EA app** from the console's plugin store. It finds the games under `EA Games` in both
Program Files folders, and every game whose own registry key names a folder elsewhere; the console
asks you to allow that game's `__Installer` folder, the one file it reads. A game that wrote no
key can still be found by adding its parent folder under **Game folders** in the plugin's
settings; the console then asks once for `*\__Installer` under it, which covers every game there.

## How it works

Every game the EA app installs has an `__Installer\installerdata.xml` in its folder, naming its
title, its content id and its exe. A tile hands the content id to the EA app's `origin2://` link,
the one Steam ROM Manager uses, so the EA app starts the game with its own checks and updates. The
EA app must be installed and signed in.

Covers come from an Art & Metadata source such as SteamGridDB or IGDB; the manifest carries none.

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
