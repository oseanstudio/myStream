import unittest
from unittest.mock import patch

from build_plan import ALL, APPLE, CLIENTS, HOST, HOSTS, IOS, LINUX, MAC, WIN, affected, outputs, select
from release_links import links


class BuildPlanTests(unittest.TestCase):
    def test_platform_scope(self):
        cases = {
            "scripts/windows/WindowPreview.cs": {WIN},
            "clients/windows/src/main.rs": {WIN},
            "crates/host/pf-clipboard/src/host/windows.rs": {WIN},
            "crates/host/punktfunk-host/src/window_capture/windows/icon.rs": {WIN},
            "clients/apple/Sources/PunktfunkClient/Home/MacStreamSources.swift": {MAC},
            "scripts/macos/myStreamUpdater.swift": {MAC},
            "clients/apple/Sources/PunktfunkKit/Input/PhoneTextEntry.swift": {IOS},
            "clients/apple/Sources/PunktfunkKit/Views/StreamViewIOS.swift": {IOS},
            "clients/apple/Sources/PunktfunkClient/ContentView.swift": APPLE,
            "clients/linux/src/main.rs": {LINUX},
            "clients/session/src/main.rs": {WIN, LINUX},
            "crates/host/pf-clipboard/src/host/session.rs": HOSTS,
            "crates/host/pf-clipboard/src/host/macos.rs": {HOST},
            "crates/client/pf-client-core/src/library.rs": CLIENTS,
            "crates/core/punktfunk-core/src/lib.rs": ALL,
            "Cargo.lock": ALL, "new-build-input": ALL, "docs/setup.md": set(),
            "plugins/example": set(), ".github/sync/features.json": set(),
        }
        for path, expected in cases.items():
            with self.subTest(path=path):
                self.assertEqual(affected(path), expected)

    def test_empty_and_initial_release(self):
        self.assertEqual(select(None, "head"), ALL)
        self.assertFalse(outputs(set())["publish"])
        self.assertFalse(outputs(APPLE)["hosts"])
        self.assertEqual(len(outputs(ALL)["matrix"]["include"]), 3)
        self.assertEqual(len(outputs(ALL)["assets"]), 4)

    def test_changes_accumulate_across_unpublished_commits_and_renames(self):
        with patch("build_plan.git", return_value="scripts/windows/a.cs\0scripts/macos/a.swift\0") as git:
            plan = outputs(select("last-published", "head"))
        git.assert_called_once_with("diff", "--name-only", "--no-renames", "-z", "last-published", "head")
        self.assertEqual([row["platform"] for row in plan["matrix"]["include"]], [WIN])
        self.assertEqual(plan["assets"], ["myStream.exe", "myStream-macOS.zip"])

    def test_unchanged_download_uses_newest_published_asset(self):
        asset = {"name": "myStream-macOS.zip", "state": "uploaded"}
        releases = [dict(tag_name="hosts-" + str(i)*12, published_at=str(i), draft=i == 3,
                         assets=[asset, dict(asset, name="myStream.exe")]) for i in range(1, 4)]
        found = list(links(releases, ["myStream.exe"], "oseanstudio/myStream"))
        self.assertEqual(len(found), 1)
        self.assertIn("hosts-222222222222/myStream-macOS.zip", found[0])
