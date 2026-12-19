"""Link to the last published copy of each unchanged client."""
import json
import os
import re
import subprocess

from build_plan import ASSETS, MAC, IOS, WIN, LINUX

LABELS = {WIN: "Windows", MAC: "Mac", IOS: "iPhone and iPad", LINUX: "Linux"}


def links(releases, assets, repo):
    missing = {name: LABELS[key] for key, name in ASSETS.items() if name not in assets}
    for release in sorted(releases, key=lambda r: r["published_at"] or "", reverse=True):
        tag = release["tag_name"]
        if release["draft"] or not re.fullmatch("hosts-[a-f0-9]{12}", tag):
            continue
        for asset in release["assets"]:
            name = asset["name"]
            if name in missing and asset["state"] == "uploaded":
                yield f"[{missing.pop(name)}](https://github.com/{repo}/releases/download/{tag}/{name})"


if __name__ == "__main__":
    repo = os.environ["GITHUB_REPOSITORY"]
    assets = json.loads(os.environ["ASSETS"])
    releases = json.loads(subprocess.check_output(["gh", "api", f"repos/{repo}/releases?per_page=100"]))
    print("Updated " + ", ".join(LABELS[k] for k, name in ASSETS.items() if name in assets)
          if any(name in assets for name in ASSETS.values()) else "Updated the Mac host")
    previous = list(links(releases, assets, repo))
    if previous:
        print("\nUnchanged downloads  ·  " + " · ".join(previous))
    print()
