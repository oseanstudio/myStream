# myStream

myStream is an Osean Studio downstream of [Punktfunk](https://git.unom.io/unom/punktfunk). See the upstream [README](../README.md) for host setup and pairing.

## Builds

- [iPhone previews](https://github.com/oseanstudio/myStream/releases?q=ios-&expanded=true) contain an unsigned device IPA. Download `myStream-iOS.ipa` and install it with AltStore, SideStore, or Sideloadly using your Apple account. GitHub builds the IPA. Your sideloading tool signs and installs it.
- [Mac builds](https://github.com/oseanstudio/myStream/actions/workflows/macos.yml) contain `Punktfunk.app` for Apple Silicon and Intel, with an ad hoc test signature.
- On Mac, **Input → Swap Command and Control** uses the existing Modifier keys mapping. On iPhone, stay in portrait and pinch the stream to zoom. The viewport follows the host pointer. A tap on a text cursor can open the iPhone keyboard, and the keyboard supports swipe typing and pasting text. Three-finger swipe up still opens it manually.

## Upstream updates

[Sync Punktfunk upstream](https://github.com/oseanstudio/myStream/actions/workflows/upstream.yml) checks the canonical Gitea server twice an hour and can also run manually. The `upstream/punktfunk` branch tracks upstream development. When Punktfunk publishes a stable release, the workflow merges it with `main` on a candidate branch. Both Apple build jobs must pass before the candidate can fast-forward `main`. A conflicting merge opens a draft PR. The [plugin catalog](../plugins/README.md) tracks the other unom repositories separately.

Keep each myStream feature in a separate commit and add its commit, upstream baseline, paths, and commit-subject pattern to [features.json](sync/features.json). The updater checks stable upstream commits against these entries. It opens a draft PR with the upstream evidence and reverts the downstream commit when the revert is clean. Review the behavior before merging. The matcher uses commit descriptions and paths, so it can miss an equivalent implementation described differently.

The [MIT](../LICENSE-MIT) and [Apache 2.0](../LICENSE-APACHE) licenses and [third-party notices](../THIRD-PARTY-NOTICES.txt) cover the Punktfunk base.
