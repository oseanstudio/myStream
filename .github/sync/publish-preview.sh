#!/usr/bin/env bash
set -euo pipefail

tag=$1
shift
[[ "$REVISION" =~ ^[0-9a-f]{40}$ ]]
[[ "$(git rev-parse HEAD)" == "$REVISION" ]]

git fetch --depth=1 --no-tags origin refs/heads/main
if [[ "$(git rev-parse FETCH_HEAD)" != "$REVISION" ]]; then
    echo "::notice::A newer revision is on main. This build remains available as workflow artifacts."
    exit 0
fi

ref="refs/tags/$tag"
if [[ -z "$(git ls-remote --refs origin "$ref")" ]]; then
    git push origin "HEAD:$ref"
fi
[[ "$(git ls-remote --refs origin "$ref")" == "$REVISION"$'\t'"$ref" ]]

if ! gh release view "$tag" --repo "$GITHUB_REPOSITORY" >/dev/null 2>&1; then
    gh release create "$tag" --verify-tag --repo "$GITHUB_REPOSITORY" --prerelease "$@"
fi
gh release view "$tag" --repo "$GITHUB_REPOSITORY" --json url --jq .url >> "$GITHUB_STEP_SUMMARY"
