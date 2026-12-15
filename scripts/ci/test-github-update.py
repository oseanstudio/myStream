import hashlib
import io
import runpy
import tarfile
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

updater = runpy.run_path("crates/client/pf-client-core/src/github_update.py")
built = "2026-10-24T01:00:00Z"
current = "111111111111"
new = "222222222222"
asset = dict(name=updater["ASSET"], state="uploaded", size=3,
             digest="sha256:" + hashlib.sha256(b"abc").hexdigest(),
             browser_download_url=updater["ROOT"] + "hosts-" + new + "/" + updater["ASSET"])
release = dict(tag_name="hosts-" + new, published_at="2026-10-25T01:00:00Z", draft=False, assets=[asset])


class UpdateTest(unittest.TestCase):
    def test_feed(self):
        select = updater["select"]
        self.assertEqual(select([release], current, built), (new, asset))
        for ignored in (dict(draft=True), dict(tag_name="hosts-" + current),
                        dict(tag_name="other"), dict(published_at=built)):
            self.assertEqual(select([{**release, **ignored}], current, built), (current, None))
        for invalid in (dict(browser_download_url="https://example.org"), dict(digest=None), dict(size=0)):
            with self.assertRaises(ValueError):
                select([dict(release, assets=[{**asset, **invalid}])], current, built)

    def test_digest(self):
        for data in (b"abc", b"bad", b"abcd"):
            with tempfile.TemporaryDirectory() as folder, patch("urllib.request.urlopen", return_value=io.BytesIO(data)):
                path = Path(folder) / "archive"
                if data == b"abc":
                    updater["download"](asset, path)
                    self.assertEqual(path.read_bytes(), data)
                else:
                    with self.assertRaises(ValueError):
                        updater["download"](asset, path)

    def test_archive(self):
        for name in ("punktfunk-session", "../outside", "unexpected"):
            with tempfile.TemporaryDirectory() as folder:
                stage = Path(folder)
                archive = stage / "release.tar.gz"
                with tarfile.open(archive, "w:gz") as stream:
                    for filename in ("punktfunk-client", name):
                        entry = tarfile.TarInfo(filename)
                        entry.size = 5
                        stream.addfile(entry, io.BytesIO(b"\x7fELF\x02"))
                if name == "punktfunk-session":
                    updater["unpack"](archive, stage)
                else:
                    with self.assertRaises(ValueError):
                        updater["unpack"](archive, stage)


if __name__ == "__main__":
    unittest.main()
