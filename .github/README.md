# myStream

myStream is an Osean Studio downstream of [Punktfunk](https://git.unom.io/unom/punktfunk). See the upstream [README](../README.md) for host setup and pairing.

## Builds

- [iPhone previews](https://github.com/oseanstudio/myStream/releases?q=ios-&expanded=true) contain an unsigned device IPA. Download `myStream-iOS.ipa` and install it with AltStore, SideStore, or Sideloadly using your Apple account. GitHub builds the IPA. Your sideloading tool signs and installs it.
- [Mac previews](https://github.com/oseanstudio/myStream/releases?q=macos-&expanded=true) contain `Punktfunk.app` for Apple Silicon and Intel, with an ad hoc test signature.
- [Host previews](https://github.com/oseanstudio/myStream/releases?q=hosts-&expanded=true) provide executables for Windows x64, macOS Apple Silicon, and Linux x64. Follow the upstream setup guide for host drivers, permissions, and pairing.
- On Mac, **Input → Swap Command and Control** uses the existing Modifier keys mapping. On iPhone, stay in portrait and pinch the stream to zoom. The viewport follows the host pointer. A tap on a text cursor can open the iPhone keyboard, and the keyboard supports swipe typing and pasting text. Three-finger swipe up still opens it manually.

### Paste iPhone files

Run a matching myStream host. In the host's web console, choose **Host → Streaming → Shared clipboard → Text and files**. The iPhone's access level needs **Clipboard**. On the iPhone, enable **Share clipboard** under **Host details → Connection** and reconnect. Copy files in the iPhone Files app, open the myStream keyboard, and tap **Paste**. Then paste in the host file manager. Keep the stream open until the copy finishes.

The preview accepts regular files exposed by iOS paste providers. Each paste can contain up to 16 files and 64 MiB total. A stream can stage four file pastes before it needs to reconnect.

### View a Windows app window from Mac

Extract the Windows host preview and use the existing myStream client on your Mac. On your unlocked Windows desktop, open the app and run these commands from the extracted folder.

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\start-window-preview.ps1
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\start-window-preview.ps1 -AppProcessId 1234
```

Replace `1234` with the listed process ID. In a second PowerShell window, run the same launcher command with `-Pair` to get a PIN. In myStream on Mac, add the Windows PC's LAN address with port `48100` and enter that PIN. Start the stream from the host card.

The preview shares one window in SDR with audio and remote input off. It keeps its pairing separate from the regular host. To change apps, stop the preview with Ctrl+C and start it with the new process ID.

## Upstream updates

[Sync Punktfunk upstream](https://github.com/oseanstudio/myStream/actions/workflows/upstream.yml) checks the canonical Gitea server twice an hour and can also run manually. The `upstream/punktfunk` branch tracks upstream development. When Punktfunk publishes a stable release, the workflow merges it with `main` on a candidate branch. The Apple client and native host builds must pass before the candidate can fast-forward `main`. A conflicting merge opens a draft PR. The [plugin catalog](../plugins/README.md) tracks the other unom repositories separately.

Keep each myStream feature in a separate commit and add its commit, upstream baseline, paths, and commit-subject pattern to [features.json](sync/features.json). The updater checks stable upstream commits against these entries. It opens a draft PR with the upstream evidence and reverts the downstream commit when the revert is clean. Review the behavior before merging. The matcher uses commit descriptions and paths, so it can miss an equivalent implementation described differently.

The [MIT](../LICENSE-MIT) and [Apache 2.0](../LICENSE-APACHE) licenses and [third-party notices](../THIRD-PARTY-NOTICES.txt) cover the Punktfunk base.
