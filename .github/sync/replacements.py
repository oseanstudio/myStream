#!/usr/bin/env python3
"""Propose removing a downstream feature when the stable upstream log matches it."""

import json
from pathlib import Path
import re
import subprocess

from upstream import CONFIG, PROJECT, command, fetch_core_head, fetch_release, git, open_pr


def propose(feature, stable):
    feature_id = feature["id"]
    branch = f"automation/replace-{feature_id}"
    if any(subject == f"chore(features): retire {feature_id}" for subject in
           git("log", "--format=%s", "main").splitlines()):
        return
    baseline = feature["baseline"]
    matches = [line for line in git("log", "--format=%H %s", f"{baseline}..{stable}", "--",
                                   *feature["paths"]).splitlines()
               if re.search(feature["subject"], line[41:], flags=re.IGNORECASE)]
    if not matches:
        return
    body = "The stable Punktfunk release has a candidate for the downstream feature.\n\n"
    for match in matches[:8]:
        sha, subject = match.split(" ", 1)
        body += f"- [{sha[:9]}]({PROJECT.removesuffix('.git')}/commit/{sha}) {subject}\n"
    body += "\nVerify behavior and build the iPhone and Mac clients before merging."
    if git("ls-remote", "--heads", "origin", f"refs/heads/{branch}"):
        open_pr("main", branch, f"chore(features): review upstream {feature_id}", body)
        return
    git("switch", "--create", branch, "main")
    try:
        revert = command("git", "revert", "--no-commit", *reversed(feature["commits"]), check=False)
        if revert.returncode:
            git("revert", "--abort")
            report = Path(f".github/sync/retire-{feature_id}.md")
            report.write_text(body + "\n\nThe revert overlaps later changes. Remove the feature by hand.\n",
                              encoding="utf-8")
            git("add", "--", str(report))
            git("commit", "-m", f"chore(features): review upstream {feature_id}")
        else:
            if command("git", "diff", "--cached", "--quiet", check=False).returncode == 0:
                return
            git("commit", "-m", f"chore(features): retire {feature_id}")
        git("push", "origin", f"HEAD:refs/heads/{branch}")
        open_pr("main", branch, f"chore(features): review upstream {feature_id}", body)
    finally:
        git("switch", "main")


def main():
    release_file = CONFIG / "stable-release.json"
    if not release_file.exists():
        return
    release = json.loads(release_file.read_text(encoding="utf-8"))
    fetch_core_head()
    stable = fetch_release(release["version"])
    if stable != release["revision"]:
        raise RuntimeError("release tag no longer names the pinned revision")
    for feature in json.loads((CONFIG / "features.json").read_text(encoding="utf-8")):
        propose(feature, stable)


if __name__ == "__main__":
    try:
        main()
    except subprocess.CalledProcessError as error:
        raise SystemExit(error.stderr.strip() or str(error)) from None
