"""Select myStream packages changed since the last published preview."""
import argparse
import json
import os
from pathlib import Path
import re
import subprocess

MAC, IOS, WIN, LINUX, HOST = "mac", "iphone", "windows-x64", "linux-x64", "macos-arm64"
APPLE = {MAC, IOS}
HOSTS = {WIN, LINUX, HOST}
CLIENTS = APPLE | {WIN, LINUX}
ALL = HOSTS | APPLE
MATRIX = {
    WIN: {"runner": "windows-2025", "features": "nvenc,qsv"},
    HOST: {"runner": "xcode-27", "features": ""},
    LINUX: {"runner": "ubuntu-26.04", "features": "nvenc,vulkan-encode"},
}
ASSETS = {
    WIN: "myStream.exe", MAC: "myStream-macOS.zip", IOS: "myStream-iOS.ipa",
    LINUX: "myStream-client-linux-x64.tar.gz",
}


def affected(path):
    name = path.rsplit("/", 1)[-1]
    if path.startswith(("docs/", "docs-site/", ".github/", ".agents/", ".gitea/", "plugins/",
                        "clients/android/", "clients/decky/", "clients/apple/Tests/", "fuzz/")):
        return set()
    if path in {".gitmodules", ".gitignore", "rustfmt.toml"} or name.endswith(".md"):
        return set()
    if path.startswith(("scripts/windows/", "clients/windows/", "packaging/windows/", "packaging/winget/")):
        return {WIN}
    if path.startswith(("scripts/macos/", "packaging/macos/")):
        return {MAC}
    if path.startswith("clients/apple/"):
        if name in {"MacHostWindow.swift", "MacShellView.swift", "MacStreamSources.swift",
                    "MacPreviewHelper.swift", "MacPreviewUpdate.swift", "MacPreviewIdentityStorage.swift",
                    "MacScreen.swift", "PhoneFileBundle.swift", "PhoneTextEntry.swift", "PhoneStreamViewport.swift"}:
            return {MAC} if name.startswith("Mac") else {IOS}
        if name in {"AppWindowSizing.swift", "SettingsView+SwapCommand.swift", "ScreenWindows.swift",
                    "Punktfunk-macOS.entitlements", "Punktfunk.xcscheme"}:
            return {MAC}
        if name in {"StreamViewIOS.swift", "LandscapeLock.swift", "Punktfunk-iOS.xcscheme"}:
            return {IOS}
        return APPLE
    if path.startswith(("scripts/build-xcframework", "include/", "crates/client/punktfunk-ffi/",
                        "l10n/messages/apple/")):
        return APPLE
    if path.startswith(("clients/linux/", "scripts/ci/test-github-update.py", "packaging/linux/")):
        return {LINUX}
    if path.startswith(("clients/session/", "l10n/messages/desktop/")):
        return {WIN, LINUX}
    if path.startswith(("clients/shared/", "l10n/messages/client/", "l10n/messages/console/")):
        return CLIENTS
    if path.startswith(("l10n/messages/host/", "l10n/messages/web/", "web/")):
        return HOSTS
    if path.startswith(("l10n/messages/android/", "l10n/messages/decky/")):
        return set()
    if path.startswith(("crates/host/", "crates/client/", "crates/codec/")):
        for platform, target in (("windows", WIN), ("linux", LINUX), ("macos", HOST)):
            if "/" + platform + "/" in path or name == platform + ".rs":
                return {MAC if target == HOST and path.startswith("crates/client/") else target}
        crate = path.split("/")[2]
        if crate in {"punktfunk-capture-worker", "pf-encode-win", "pf-encode-session",
                     "pf-paths-win", "pf-win-display", "pf-dxvadec"}:
            return {WIN}
        if crate in {"pf-libva", "pf-v4l2", "pf-v4l2dec", "pf-vaapi", "pf-portal"}:
            return {LINUX}
        if path.startswith("crates/host/"):
            return HOSTS
        if path.startswith("crates/client/"):
            return {LINUX} if name == "github_update.py" else CLIENTS
    # Shared core, lockfiles and unclassified inputs must never silently lose a build.
    return ALL


def git(*args):
    return subprocess.check_output(["git", *args]).decode("utf-8", "surrogateescape")


def baseline(revision):
    # A cancelled or failed push still needs its changes in the next successful release.
    releases = json.loads(subprocess.check_output([
        "gh", "api", "repos/" + os.environ["GITHUB_REPOSITORY"] + "/releases?per_page=100",
        "--jq", "[.[] | select(.draft == false) | {tag_name, published_at}]",
    ]))
    for item in sorted(releases, key=lambda r: r["published_at"] or "", reverse=True):
        tag = item["tag_name"]
        if not re.fullmatch(r"hosts-[0-9a-f]{12}", tag):
            continue
        ref = "refs/tags/" + tag
        commit = git("rev-parse", "--verify", ref + "^{commit}").strip()
        if commit.startswith(tag[6:]) and subprocess.run(
                ["git", "merge-base", "--is-ancestor", commit, revision]).returncode == 0:
            return commit
    return None


def select(base, revision):
    if not base:
        return ALL
    paths = git("diff", "--name-only", "--no-renames", "-z", base, revision).split("\0")
    return set().union(*(affected(p) for p in paths if p))


def outputs(targets):
    rows = [dict(platform=k, **v) for k, v in MATRIX.items() if k in targets]
    assets = [v for k, v in ASSETS.items() if k in targets]
    if targets == {HOST}:
        assets.append("myStream-host-macos-arm64.tar.gz")
    return dict(mac=MAC in targets, iphone=IOS in targets, hosts=bool(rows),
                matrix={"include": rows}, assets=assets, publish=bool(assets))


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--full", action="store_true")
    args = parser.parse_args()
    revision = git("rev-parse", "HEAD").strip()
    base = None if args.full else baseline(revision)
    targets = select(base, revision)
    print("Comparing", base or "full build", "to", revision)
    print("Selected packages:", ", ".join(sorted(targets)) or "none")
    with Path(os.environ["GITHUB_OUTPUT"]).open("a", encoding="utf-8") as output:
        for key, value in outputs(targets).items():
            print(f"{key}={json.dumps(value, separators=(',', ':'))}", file=output)


if __name__ == "__main__":
    main()
