# punktfunk-plugin-waydroid

A [punktfunk](https://git.unom.io/unom/punktfunk) host plugin that adds the Android apps installed
in [Waydroid](https://waydro.id) to the host's library, so an Android game starts from any client.
Linux only.

## Use

Install **Waydroid** from the console's plugin store. Every app Waydroid shows in your desktop menu
appears in the library, except Android's own (Settings, Files, Contacts, the browser, the store).
Installing or removing an app in Waydroid updates the library.

A tile runs the same `waydroid app launch <package>` line as the menu entry, which starts the
Waydroid session first if it isn't running. Waydroid shows each app in its own window.

## What it can't do

- The host can't tell when an Android app quits: it runs inside the Waydroid container. Ending the
  stream when the game exits, and closing the game when the stream ends, don't apply to these
  titles.
- Covers come from an Art & Metadata source such as SteamGridDB or IGDB. The plugin sends only the
  app's icon.

## Develop

```sh
bun install
bun test
bunx tsc --noEmit
bunx biome check
bun src/cli.ts scan --preview   # what a sync would send, on a Waydroid host
```

Licensed MIT OR Apache-2.0.

## Use of AI

This project uses AI for writing code.
