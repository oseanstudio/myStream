"""User-owned x64 Linux archive. Never invoke a package manager or a shell."""
import hashlib
import json
import os
import re
import shutil
import stat
import sys
import tarfile
import tempfile
import urllib.request
from pathlib import Path

API = "https://api.github.com/repos/oseanstudio/myStream/releases?per_page=100"
ROOT = "https://github.com/oseanstudio/myStream/releases/download/"
ASSET = "myStream-client-linux-x64.tar.gz"
FILES = ("punktfunk-session", "punktfunk-client")
LIMIT = 512 * 1024 * 1024


def select(releases, revision, built):
    if not re.fullmatch(r"[0-9a-f]{12}", revision) or not re.fullmatch(r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ", built):
        raise ValueError("build stamp")
    for release in sorted(releases, key=lambda r: r.get("published_at") or "", reverse=True):
        tag = release["tag_name"]
        if release["draft"] or not re.fullmatch("hosts-[0-9a-f]{12}", tag):
            continue
        if tag == "hosts-" + revision or release["published_at"] <= built:
            break
        for asset in release["assets"]:
            if asset["name"] != ASSET or asset["state"] != "uploaded":
                continue
            if (asset["browser_download_url"] != ROOT + tag + "/" + ASSET
                    or not re.fullmatch("sha256:[0-9a-f]{64}", asset.get("digest") or "")
                    or not 0 < asset["size"] <= LIMIT):
                raise ValueError("release metadata")
            return tag[6:], asset
    return revision, None


def download(asset, archive):
    digest = hashlib.sha256()
    with urllib.request.urlopen(asset["browser_download_url"], timeout=60) as source, archive.open("xb") as out:
        while True:
            block = source.read(1024 * 1024)
            if not block:
                break
            if out.tell() + len(block) > asset["size"]:
                raise ValueError("download limit")
            digest.update(block)
            out.write(block)
    if archive.stat().st_size != asset["size"] or "sha256:" + digest.hexdigest() != asset["digest"]:
        raise ValueError("release digest")


def unpack(archive, stage):
    with tarfile.open(archive, "r|gz") as stream:
        for item in stream:
            if item.name not in FILES or not item.isfile() or not 0 < item.size <= LIMIT:
                raise ValueError("archive contents")
            target = stage / item.name
            with stream.extractfile(item) as src, target.open("xb") as dst:
                shutil.copyfileobj(src, dst)
            target.chmod(0o755)
    for name in FILES:
        with (stage / name).open("rb") as binary:
            if binary.read(5) != b"\x7fELF\x02":
                raise ValueError("Linux executable")


def install(exe, asset):
    import fcntl
    root = exe.parent
    if os.geteuid() == 0 or exe.name != FILES[1]:
        raise PermissionError("user installation required")
    with os.fdopen(os.open(exe, os.O_RDONLY), "rb") as current:
        fcntl.flock(current, fcntl.LOCK_EX | fcntl.LOCK_NB)
        if not os.path.samefile(current.fileno(), "/proc/%d/exe" % os.getppid()) or not os.path.samefile(current.fileno(), exe):
            raise ValueError("client changed")
        for path in (root, root / FILES[0], exe):
            info = path.lstat()
            if (info.st_uid != os.getuid() or info.st_mode & 0o022
                    or (path != root and not stat.S_ISREG(info.st_mode))):
                raise PermissionError("private installation required")
        with tempfile.TemporaryDirectory(dir=root) as folder:
            stage = Path(folder)
            archive = stage / "release.tar.gz"
            download(asset, archive)
            unpack(archive, stage)
            session = root / FILES[0]
            backup = stage / "old-session"
            os.link(session, backup)
            os.replace(stage / FILES[0], session)
            try:
                os.replace(stage / FILES[1], exe)
            except OSError:
                os.replace(backup, session)
                raise


def main(action, revision, built, executable):
    with urllib.request.urlopen(API, timeout=15) as response:
        releases = json.loads(response.read(16 * 1024 * 1024))
    latest, asset = select(releases, revision, built)
    if action == "apply" and asset:
        install(Path(executable), asset)
    print(latest)


if __name__ == "__main__":
    main(*sys.argv[1:])
