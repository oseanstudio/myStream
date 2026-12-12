# myStream

myStream is an Osean Studio downstream of [Punktfunk](https://git.unom.io/unom/punktfunk). See the upstream [README](../README.md) for host setup and pairing.

## Builds

- [iPhone previews](https://github.com/oseanstudio/myStream/releases?q=ios-&expanded=true) contain an unsigned device IPA. Download `myStream-iOS.ipa` and install it with AltStore, SideStore, or Sideloadly using your Apple account. GitHub builds the IPA. Your sideloading tool signs and installs it.
- [Mac previews](https://github.com/oseanstudio/myStream/releases?q=macos-&expanded=true) contain `myStream.app` for Apple Silicon and Intel, with an ad hoc test signature.
- [Host previews](https://github.com/oseanstudio/myStream/releases?q=hosts-&expanded=true) provide executables for Windows x64, macOS Apple Silicon, and Linux x64. Follow the upstream setup guide for host drivers, permissions, and pairing.
- On Mac, **Input → Swap Command and Control** uses the existing Modifier keys mapping. On iPhone, stay in portrait and pinch the stream to zoom. The viewport follows the host pointer. A tap on a text cursor can open the iPhone keyboard, and the keyboard supports swipe typing and pasting text. Three-finger swipe up still opens it manually.

### Paste iPhone files

Run a matching myStream host. In the host's web console, choose **Host → Streaming → Shared clipboard → Text and files**. The iPhone's access level needs **Clipboard**. On the iPhone, enable **Share clipboard** under **Host details → Connection** and reconnect. Copy files in the iPhone Files app, open the myStream keyboard, and tap **Paste**. Then paste in the host file manager. Keep the stream open until the copy finishes.

The preview accepts regular files exposed by iOS paste providers. Each paste can contain up to 16 files and 64 MiB total. A stream can stage four file pastes before it needs to reconnect.

### View a Windows app window from Mac

Open `myStream.exe` from the Windows preview. The Windows PC appears in myStream on your Mac, and the launcher shows the pairing PIN. Choose an open app and select **Share app** to start capture. The launcher shows the host address for manual pairing if discovery is unavailable.

The preview shares one window in SDR with audio and remote input off. It keeps its pairing separate from the regular host. Select **Stop sharing** to switch apps.

### Start the host at sign-in

Install **myStream-Setup.msi** on Windows. Startup Apps lists **myStream**, which starts the window host in the tray at sign-in. The installed macOS and Linux hosts use their platform's sign-in services.

### Connect to Windows before sign-in

Choose **Install the system host for remote sign-in** at the end of Windows setup, or open **myStream System Host Setup** from Start. Confirm the administrator prompt in the signed Punktfunk installer. Its Windows service starts before sign-in. myStream uses that host when installed and pairs through its tray or web console. Approve input access for the device that will sign in. Previously approved devices keep the permissions stored by their host.

### Approve a pairing request

In the client, select a discovered host and choose **Request access**. Match the request's device code on the host before approving it.

- **Windows preview** ? Open the myStream tray menu and choose **Approve pairing request?**.
- **macOS host app** ? Open the host's menu bar icon and approve the request under **Pairing**.
- **Linux** ? Choose **Approve pairing request?** from the host tray or open **Devices** in the host's web console.

From a host terminal, `punktfunk-host ctl pending --json` lists requests. The device code is the first 16 hex digits of the fingerprint. Use `punktfunk-host ctl approve <ID>` to approve the matching request. Hosts require a PIN for requests from outside the local network.

### Start a Library app from the Windows taskbar

In the Windows Library, open a paired host's title menu and choose **Open in separate window**. Pin the resulting window on the taskbar to reconnect to that title. **Create shortcut** adds the same launch to the Desktop.

## App updates

The home screen shows **Update available** when the installed channel has a newer build.

- Windows and Mac previews check GitHub and use their in-app installers.
- iPhone previews open the matching GitHub release for sideloading.
- The packaged Linux client uses its signed update feed and existing package updater.
- Stable Android sideload builds open the matching Punktfunk release. Google Play manages Play installations.

myStream previews include upstream changes after the snapshot sync imports and builds them.

## Upstream updates

[Sync Punktfunk upstream](https://github.com/oseanstudio/myStream/actions/workflows/upstream.yml) checks the canonical Gitea server twice an hour and can also run manually. The `upstream/punktfunk` branch records snapshots of upstream development. For a stable release, the workflow combines the previous upstream tree, the new upstream tree, and the current myStream tree. It commits the result on a candidate branch with the source revision recorded. The Apple client and native host builds must pass before the candidate can fast-forward `main`. A conflict opens a draft with the source revision for manual review. The [plugin catalog](../plugins/README.md) tracks the other unom repositories separately.

Keep each myStream feature in a separate commit and add its commit, upstream baseline, paths, and commit-subject pattern to [features.json](sync/features.json). The updater checks stable upstream commits against these entries. It opens a draft PR with the upstream evidence and reverts the downstream commit when the revert is clean. Review the behavior before merging. The matcher uses commit descriptions and paths, so it can miss an equivalent implementation described differently.

The [MIT](../LICENSE-MIT) and [Apache 2.0](../LICENSE-APACHE) licenses and [third-party notices](../THIRD-PARTY-NOTICES.txt) cover the Punktfunk base.
