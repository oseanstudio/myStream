import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import upstream


class SnapshotTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.repo = self.root / "repo"
        self.repo.mkdir()
        self.remote = self.root / "remote"
        cwd = Path.cwd()
        os.chdir(self.repo)
        self.addCleanup(os.chdir, cwd)
        upstream.git("init", "--initial-branch=source")
        upstream.git("config", "user.name", "Snapshot test")
        upstream.git("config", "user.email", "snapshot@example.com")
        upstream.git("init", "--bare", str(self.remote))
        upstream.git("remote", "add", "origin", str(self.remote))
        self.baseline = self.commit("shared.txt", "common", "upstream baseline")

    def commit(self, name, content, message):
        path = Path(name)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(content + "\n", encoding="utf-8")
        upstream.git("add", "--", name)
        upstream.git("commit", "-m", message)
        return upstream.git("rev-parse", "HEAD")

    def downstream(self, name, content):
        root = upstream.git("commit-tree", f"{self.baseline}^{{tree}}", "-m", "initial snapshot")
        upstream.git("switch", "--detach", root)
        return self.commit(name, content, "downstream change")

    def remote_tip(self, branch):
        return upstream.git("--git-dir", str(self.remote), "rev-parse", f"refs/heads/{branch}")

    def test_release_import_keeps_downstream_content_without_upstream_parents(self):
        incoming = self.commit("shared.txt", "upstream change", "upstream release")
        local = self.downstream("myStream.txt", "local edit")
        applied = upstream.sync_release("v1.1.0", incoming, self.baseline)
        self.assertEqual(applied, incoming)
        self.assertEqual(Path("shared.txt").read_text(encoding="utf-8"), "upstream change\n")
        self.assertEqual(Path("myStream.txt").read_text(encoding="utf-8"), "local edit\n")
        upstream.git("commit", "-m", "import release")
        self.assertEqual(upstream.git("show", "-s", "--format=%P", "HEAD"), local)
        self.assertFalse(upstream.ancestor(incoming, "HEAD"))

    def test_stable_tag_behind_imported_snapshot_keeps_the_newer_tree(self):
        stable = self.baseline
        self.baseline = self.commit("shared.txt", "already imported", "newer upstream tree")
        local = self.downstream("myStream.txt", "local edit")
        applied = upstream.sync_release("v1.1.0", stable, self.baseline)
        self.assertEqual(applied, self.baseline)
        self.assertEqual(upstream.git("rev-parse", "HEAD"), local)
        self.assertEqual(Path("shared.txt").read_text(encoding="utf-8"), "already imported\n")
        self.assertEqual(upstream.git("status", "--porcelain"), "")

    def test_conflict_reports_on_a_downstream_branch(self):
        incoming = self.commit("shared.txt", "upstream change", "upstream release")
        local = self.downstream("shared.txt", "local edit")
        config = self.repo / ".github" / "sync"
        config.mkdir(parents=True)
        with patch.object(upstream, "CONFIG", config), patch.object(upstream, "open_pr") as open_pr:
            with self.assertRaisesRegex(RuntimeError, "overlaps downstream"):
                upstream.sync_release("v1.1.0", incoming, self.baseline)
            open_pr.assert_called_once()
        review = self.remote_tip("automation/snapshot-punktfunk-v1.1.0")
        self.assertEqual(upstream.git("show", "-s", "--format=%P", review), local)
        self.assertFalse(upstream.ancestor(incoming, review))
        self.assertEqual(Path("shared.txt").read_text(encoding="utf-8"), "local edit\n")

    def test_upstream_automation_changes_are_held_for_review(self):
        incoming = self.commit(".github/workflows/other.yml", "upstream workflow", "workflow")
        local = self.downstream("myStream.txt", "local edit")
        with patch.object(upstream, "open_conflict_pr") as review:
            with self.assertRaisesRegex(RuntimeError, "paths managed by myStream"):
                upstream.sync_release("v1.1.0", incoming, self.baseline)
            review.assert_called_once()
        self.assertEqual(upstream.git("rev-parse", "HEAD"), local)
        self.assertFalse(Path(".github/workflows/other.yml").exists())

    def test_tracking_branch_appends_snapshots_once_per_source(self):
        branch = "upstream/punktfunk"
        with patch.object(upstream, "fetch_core_head", return_value=self.baseline):
            upstream.mirror_core_head()
            first = self.remote_tip(branch)
            upstream.mirror_core_head()
        self.assertEqual(first, self.remote_tip(branch))
        self.assertFalse(upstream.ancestor(self.baseline, first))

        incoming = self.commit("shared.txt", "new upstream code", "upstream change")
        with patch.object(upstream, "fetch_core_head", return_value=incoming):
            upstream.mirror_core_head()
        second = self.remote_tip(branch)
        self.assertEqual(upstream.git("rev-parse", f"{second}^{{tree}}"),
                         upstream.git("rev-parse", f"{incoming}^{{tree}}"))
        self.assertEqual(upstream.git("show", "-s", "--format=%P", second), first)
        self.assertFalse(upstream.ancestor(incoming, second))


if __name__ == "__main__":
    unittest.main()
