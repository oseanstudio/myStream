# @punktfunk/plugin-ubisoft

Adds your installed **Ubisoft Connect** games to a Punktfunk host's library, with the session
ending when you quit the game.

Install it from the host's plugin store (**Library → Game sources → Add a source**), or:

```sh
punktfunk-host plugins add ubisoft
```

Nothing to configure. **Windows hosts only**: Ubisoft Connect has no Linux client, so on Linux the
source reports "absent" and lists nothing — Heroic or Lutris cover Ubisoft titles there.

## What it reads

Ubisoft Connect registers every install in the registry, and that is all this plugin touches:

- `HKLM\SOFTWARE\WOW6432Node\Ubisoft\Launcher\Installs\<gameId>` — one subkey per installed game;
  its `InstallDir` is where the game lives. Entries whose folder no longer exists are skipped.
- `HKLM\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\Uplay Install <gameId>` —
  its `DisplayName` is the title. When Ubisoft wrote none, the install folder's name is used.

No art: Ubisoft Connect keeps nothing usable on disk, and the plugin makes no network calls.

## How launching works

Launching hands off to Ubisoft Connect (`uplay://launch/<gameId>/0`), which starts the game
itself — so Connect must be signed in, and the host never owns the game's process directly. Each
entry carries its install directory as a detect hint, which is how the host still tells when the
*game* exits and ends the streaming session instead of leaving you on a bare desktop.

Entries are published as `ubisoft:<gameId>`, the id Ubisoft itself uses for the title.

## Commands

```sh
punktfunk-plugin-ubisoft detect            # is Ubisoft Connect installed on this host?
punktfunk-plugin-ubisoft scan --preview    # what WOULD be synced, as JSON (works with no host)
punktfunk-plugin-ubisoft uninstall         # drop the games and release the store claim
```

The kit's `parity` verb is there too, but it has no baseline for this store: Punktfunk never had a
built-in Ubisoft scanner, so there is nothing to compare against. `scan --preview` on a host with
games installed is the release check.

## Development

```sh
bun install
bun run typecheck && bun test && bun run build
```

The framework — store claim, sync engine, `__config`, CLI verbs, and the `reg.exe` reader — lives
in [`@punktfunk/plugin-kit/library`](https://git.unom.io/unom/punktfunk/src/branch/main/plugin-kit).
This package is the Ubisoft-specific part: walk the `Installs` key, normalize `InstallDir`, look up
the title, map to entries. The unit tests pin that mapping against real `reg.exe` output, so they
run without Windows.

## License

MIT OR Apache-2.0.
