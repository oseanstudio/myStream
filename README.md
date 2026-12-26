# @punktfunk/plugin-lutris

Adds your installed **Lutris** games to a Punktfunk host's library — with their cover art, and with
the session ending when you quit the game.

Install it from the host's plugin store (**Library → Game sources → Add a source**), or:

```sh
punktfunk-host plugins add lutris
```

Nothing to configure: it finds `pga.db` in the usual places (XDG data dir, `~/.local/share/lutris`,
Flatpak) and syncs from there. If yours lives somewhere else, set the path in
**Library → Game sources → Lutris → Settings**.

Age ratings (ESRB, PEGI, USK) come from the store data Lutris keeps for Epic and Amazon titles, and
from GOG's public catalogue for GOG ones. Few Epic titles carry one.

## What it replaces

Punktfunk used to scan Lutris from inside the host. This plugin is that scanner, lifted out — so you
install it only if you use Lutris, and it can be updated without updating the host.

It claims the `lutris` store, which means your games keep **exactly** the ids they had before:
Moonlight pins, cached box art, and your enabled/disabled state all carry over, and the host's
built-in scanner switches itself off while this is installed. Remove the plugin and the built-in
comes straight back.

## Commands

```sh
punktfunk-plugin-lutris detect            # is Lutris installed on this host?
punktfunk-plugin-lutris scan --preview    # what WOULD be synced, as JSON (works with no host)
punktfunk-plugin-lutris uninstall         # drop the games and release the store claim
```

## Parity — the release gate

Unit tests pin the parsing. What actually has to hold is that this plugin reproduces the in-host
scanner it replaces, down to the ids — a plugin that parses perfectly but emits `lutris:12.0`
instead of `lutris:12` breaks every Moonlight pin on the host, and no unit test notices.

So, on a box with Lutris installed, **before** installing this plugin:

```sh
punktfunk-plugin-lutris parity --snapshot before.json   # host still on its built-in scanner
punktfunk-plugin-lutris parity --compare  before.json   # offline; exits non-zero on any difference
```

`--compare` runs this plugin's own scan and diffs it: ids, titles, launch recipes, roles and
metadata exactly; art by **presence, not value** — the representation legitimately changes here
(the host's scanner inlined covers as `data:` URLs, this emits `file://` paths the host proxies),
so spot-check a few covers by eye once.

Do not publish a version whose parity run is red.

## Development

```sh
bun install
bun run typecheck && bun test && bun run build
```

The framework — store claim, sync engine, `__config`, CLI verbs, and the launcher-file parsers —
lives in [`@punktfunk/plugin-kit/library`](https://git.unom.io/unom/punktfunk/src/branch/main/plugin-kit).
This package is the Lutris-specific part: find `pga.db`, read it, map rows to entries. That is the
whole design — see `design/library-scanner-plugins.md` in the main repo.

## Use of AI

This project uses AI for writing code.

## License

MIT OR Apache-2.0.
