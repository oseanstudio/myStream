#!/usr/bin/env python3
"""Track Punktfunk stable releases and the public unom repository default branches."""

import argparse
from concurrent.futures import ThreadPoolExecutor
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile
from urllib.request import Request, urlopen


SERVER = "https://git.unom.io"
OWNER = "unom"
PROJECT = f"{SERVER}/{OWNER}/punktfunk.git"
FORK = "https://github.com/oseanstudio/myStream.git"
CONFIG = Path(__file__).resolve().parent
RELEASE = re.compile(r"v(\d+)\.(\d+)\.(\d+)\Z")
NAME = re.compile(r"[a-z0-9][a-z0-9-]*\Z")
SHA = re.compile(r"[0-9a-f]{40}\Z")


def command(*args, check=True, **kwargs):
    return subprocess.run(args, check=check, text=True, capture_output=True, **kwargs)


def git(*args):
    return command("git", *args).stdout.strip()


def ancestor(older, newer):
    result = command("git", "merge-base", "--is-ancestor", older, newer, check=False)
    if result.returncode not in (0, 1):
        result.check_returncode()
    return result.returncode == 0


def pages(path):
    for page in range(1, 101):
        separator = "&" if "?" in path else "?"
        request = Request(f"{SERVER}/api/v1/{path}{separator}limit=50&page={page}",
                          headers={"User-Agent": "myStream-upstream-sync"})
        with urlopen(request, timeout=30) as response:
            values = json.load(response)
        yield from values
        if len(values) < 50:
            return
    raise RuntimeError(f"pagination limit for {path}")


def latest_release():
    versions = []
    for record in pages(f"repos/{OWNER}/punktfunk/releases"):
        match = RELEASE.fullmatch(record["tag_name"])
        if match and not record["draft"] and not record["prerelease"]:
            versions.append((tuple(map(int, match.groups())), record["tag_name"]))
    if not versions:
        raise RuntimeError("no stable Punktfunk release found")
    return max(versions)[1]


def catalog():
    results = {}
    for record in pages(f"users/{OWNER}/repos"):
        name = record["name"]
        branch = record["default_branch"]
        if record.get("private") or name == "punktfunk":
            continue
        if not NAME.fullmatch(name) or not branch:
            raise RuntimeError(f"invalid public repository entry {name!r}")
        git("check-ref-format", f"refs/heads/{branch}")
        results[name] = branch
    return results


def remote_tip(name, branch):
    url = f"{SERVER}/{OWNER}/{name}.git"
    ref = f"refs/heads/{branch}"
    result = command("git", "-c", "credential.helper=", "ls-remote", "--refs", url, ref, check=False)
    if result.returncode:
        print(f"Warning: cannot read the default ref of {name}")
        return None
    found = result.stdout.split()
    if not found:
        return None
    if len(found) != 2 or not SHA.fullmatch(found[0]) or found[1] != ref:
        raise RuntimeError(f"unexpected ref response for {name}")
    return found[0]


def update_mirror(name, branch, upstream, current, candidates):
    ref = f"refs/heads/plugins/{name}"
    if current == upstream:
        return current
    source = f"{SERVER}/{OWNER}/{name}.git"
    git("fetch", "--no-tags", source, f"refs/heads/{branch}")
    incoming = git("rev-parse", "FETCH_HEAD^{commit}")
    if incoming != upstream:
        raise RuntimeError(f"{name} advanced during sync; retry")
    if git("ls-tree", "-r", "--name-only", incoming, "--", ".github/workflows"):
        raise RuntimeError(f"{name} contains GitHub workflows; review before mirroring")
    if current:
        git("fetch", "--no-tags", "origin", ref)
        if git("rev-parse", "FETCH_HEAD") != current:
            raise RuntimeError(f"mirror {name} advanced during sync; retry")
        if ancestor(incoming, current):
            return current
        if git("diff", "--name-only", current, incoming, "--", "LICENSE*", "COPYING*"):
            raise RuntimeError(f"license files changed in mirror {name}; review the license first")
        if not ancestor(current, incoming):
            merge = command("git", "merge-tree", "--write-tree", current, incoming, check=False)
            if merge.returncode != 0:
                raise RuntimeError(f"conflicting edits in mirror {name}; keep revision {current}")
            tree = merge.stdout.splitlines()[0]
            incoming = git("commit-tree", tree, "-p", current, "-p", incoming, "-m",
                           f"chore(plugins): merge upstream {name}")
    candidates.append(f"{incoming}:{ref}")
    return incoming


def sync_plugins():
    repos = catalog()
    allowed = set(json.loads((CONFIG / "mirror-licenses.json").read_text(encoding="utf-8")))
    current = {ref.removeprefix("refs/heads/plugins/"): sha for sha, ref in
               (line.split() for line in git("ls-remote", "--heads", "origin", "refs/heads/plugins/*").splitlines())}
    with ThreadPoolExecutor(max_workers=8) as executor:
        heads = list(executor.map(lambda pair: remote_tip(*pair), repos.items()))
    candidates = []
    records = []
    for (name, branch), upstream in sorted(zip(repos.items(), heads)):
        path = f"plugins/{name}"
        source = f"{SERVER}/{OWNER}/{name}.git"
        mirror = name in allowed
        if upstream is None:
            old = git("ls-files", "--stage", "--", path).split()
            if old and old[0] == "160000":
                records.append(dict(name=name, upstream=source, branch=branch, revision=old[1],
                                    status="retained pin"))
                continue
            records.append(dict(name=name, upstream=source, branch=branch, status="no default ref"))
            continue
        revision = upstream
        if mirror:
            try:
                revision = update_mirror(name, branch, upstream, current.get(name), candidates)
            except RuntimeError as error:
                print(f"Warning: {error}")
                revision = current.get(name)
                if revision is None:
                    mirror = False
                    revision = upstream
        if revision:
            Path(path).mkdir(parents=True, exist_ok=True)
            prefix = f"submodule.{path}"
            for key, value in [("path", path), ("url", FORK if mirror else source),
                               ("branch", path if mirror else branch), ("shallow", "true")]:
                git("config", "--file", ".gitmodules", f"{prefix}.{key}", value)
            git("update-index", "--add", "--cacheinfo", f"160000,{revision},{path}")
        records.append(dict(name=name, upstream=source, branch=branch, revision=revision,
                            status="mirror" if mirror else "upstream link"))
    if candidates:
        git("push", "--atomic", "origin", *candidates)
    Path("plugins").mkdir(exist_ok=True)
    Path("plugins/sources.json").write_bytes((json.dumps(records, indent=2) + "\n").encode("utf-8"))
    git("add", "--", ".gitmodules", "plugins/sources.json")
    if command("git", "diff", "--cached", "--quiet", check=False).returncode == 1:
        git("commit", "-m", "chore(plugins): update upstream repository pins")


def open_conflict_pr(version, upstream, reason):
    branch = f"automation/snapshot-punktfunk-{version}"
    title = f"chore(upstream): review Punktfunk {version}"
    body = (
        f"Punktfunk {version} needs a manual snapshot import. {reason}\n\n"
        f"Source revision: {upstream}\n"
        f"{PROJECT.removesuffix('.git')}/commit/{upstream}\n"
    )
    ref = f"refs/heads/{branch}"
    if not git("ls-remote", "--refs", "origin", ref):
        # The plugin commit must never inherit the review report.
        report = (CONFIG / f"review-{version}.md").relative_to(Path.cwd()).as_posix()
        blob = command("git", "hash-object", "-w", "--stdin", input=body).stdout.strip()
        with tempfile.TemporaryDirectory() as directory:
            env = dict(os.environ, GIT_INDEX_FILE=str(Path(directory) / "index"))
            command("git", "read-tree", "HEAD", env=env)
            command("git", "update-index", "--add", "--cacheinfo", f"100644,{blob},{report}", env=env)
            tree = command("git", "write-tree", env=env).stdout.strip()
        review = git("commit-tree", tree, "-p", "HEAD", "-m", title)
        git("push", "origin", f"{review}:{ref}")
    return open_pr("main", branch, title, body)


def open_pr(base, branch, title, body):
    repo = os.environ["GITHUB_REPOSITORY"]
    existing = command("gh", "pr", "list", "--repo", repo, "--state", "all", "--head", branch,
                       "--json", "url", "--jq", ".[0].url").stdout.strip()
    if existing:
        print(existing)
        return existing
    result = command("gh", "pr", "create", "--repo", repo, "--base", base, "--head", branch,
                     "--draft", "--title", title, "--body", body)
    print(result.stdout.strip())
    return result.stdout.strip()


def fetch_release(version):
    git("fetch", "--no-tags", PROJECT, f"refs/tags/{version}")
    return git("rev-parse", "FETCH_HEAD^{commit}")


def fetch_core_head():
    git("fetch", "--no-tags", PROJECT, "refs/heads/main")
    return git("rev-parse", "FETCH_HEAD^{commit}")


def mirror_core_head():
    incoming = fetch_core_head()
    ref = "refs/heads/upstream/punktfunk"
    current = git("ls-remote", "--refs", "origin", ref).split()
    parents = []
    if current:
        git("fetch", "--no-tags", "origin", ref)
        tip = git("rev-parse", "FETCH_HEAD^{commit}")
        if tip != current[0]:
            raise RuntimeError("Punktfunk snapshot branch advanced during sync; retry")
        source = git("show", "-s", "--format=%(trailers:key=Upstream-Revision,valueonly)", tip)
        if not SHA.fullmatch(source):
            raise RuntimeError("Punktfunk snapshot branch has no source revision")
        if source == incoming:
            return
        if not ancestor(source, incoming):
            raise RuntimeError("Punktfunk main no longer contains the last snapshot source")
        parents = ["-p", tip]
    if git("ls-tree", "-r", "--name-only", incoming, "--", ".github/workflows"):
        raise RuntimeError("Punktfunk main contains GitHub workflows; review before mirroring")
    snapshot = git("commit-tree", f"{incoming}^{{tree}}", *parents,
                   "-m", "chore(upstream): snapshot Punktfunk main",
                   "-m", f"Source: {PROJECT}\nUpstream-Revision: {incoming}")
    git("push", "origin", f"{snapshot}:{ref}")


def sync_release(version, incoming, baseline):
    if ancestor(incoming, baseline):
        return baseline
    if not ancestor(baseline, incoming):
        reason = "The release diverges from the last imported Punktfunk revision."
        open_conflict_pr(version, incoming, reason)
        raise RuntimeError(reason)
    if git("diff", "--name-only", baseline, incoming, "--", ".github", ".gitmodules", "plugins"):
        reason = "The release changes paths managed by myStream."
        open_conflict_pr(version, incoming, reason)
        raise RuntimeError(reason)
    merge = command("git", "merge-tree", "--write-tree", f"--merge-base={baseline}", "HEAD",
                    incoming, check=False)
    if merge.returncode == 1:
        reason = "The release overlaps downstream edits."
        review = open_conflict_pr(version, incoming, reason)
        message = f"Punktfunk {version} held for review. {reason} {review}"
        print(f"::notice::{message}")
        if summary := os.environ.get("GITHUB_STEP_SUMMARY"):
            with open(summary, "a", encoding="utf-8") as output:
                print(message, file=output)
        return None
    merge.check_returncode()
    tree = merge.stdout.splitlines()[0]
    git("read-tree", "-m", "-u", "HEAD", tree)
    return incoming


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--plugins-only", action="store_true")
    args = parser.parse_args()
    os.environ["GIT_TERMINAL_PROMPT"] = "0"
    base = git("rev-parse", "HEAD")
    version = ""
    core_changed = False
    if not args.plugins_only:
        mirror_core_head()
        version = latest_release()
        incoming = fetch_release(version)
        record = CONFIG / "stable-release.json"
        previous = json.loads(record.read_text(encoding="utf-8"))
        if previous["version"] == version and previous["revision"] != incoming:
            raise RuntimeError(f"upstream changed the published tag {version}")
        if previous["version"] != version:
            previous_version = tuple(map(int, previous["version"][1:].split(".")))
            if tuple(map(int, version[1:].split("."))) < previous_version:
                raise RuntimeError(f"latest upstream release moved backwards to {version}")
            baseline = sync_release(version, incoming, previous["source_baseline"])
            if baseline is None:
                version = previous["version"]
            else:
                stable = dict(version=version, revision=incoming, source_baseline=baseline)
                record.write_text(json.dumps(stable, indent=2) + "\n", encoding="utf-8")
                git("add", "--", str(record))
                verb = "import" if baseline != previous["source_baseline"] else "record"
                git("commit", "-m", f"chore(upstream): {verb} Punktfunk {version}",
                    "-m", f"Source: {PROJECT}\nUpstream-Revision: {incoming}")
                core_changed = True
    sync_plugins()
    revision = git("rev-parse", "HEAD")
    if args.plugins_only:
        return
    if revision != base:
        branch = f"automation/sync-{os.environ['GITHUB_RUN_ID']}-{os.environ['GITHUB_RUN_ATTEMPT']}"
        git("push", "origin", f"{revision}:refs/heads/{branch}")
    with open(os.environ["GITHUB_OUTPUT"], "a", encoding="utf-8") as output:
        print(f"revision={revision}", f"base={base}", f"version={version}",
              f"core_changed={str(core_changed).lower()}", sep="\n", file=output)


if __name__ == "__main__":
    try:
        main()
    except subprocess.CalledProcessError as error:
        raise SystemExit(error.stderr.strip() or str(error)) from None
