# shellcheck shell=bash
# Gitea Release helpers for this repo's CI.
#
# A trimmed sibling of `scripts/ci/gitea-release.sh` in unom/punktfunk — same API shape
# (`ensure_release` + `upsert_asset`), same hard-won behaviours, minus the parts that only the
# multi-workflow monorepo needs (concurrent attach legs, canary re-points, docs/releases bodies).
# Kept as a copy rather than shared, because this repo is standalone and a CI helper that lives in
# another repository is a dependency nobody can see.
#
# The two behaviours worth carrying over verbatim:
#
#   - **A plain asset POST 409s when an asset of that name already exists**, so re-running a tag's
#     workflow would fail after publishing perfectly. `upsert_asset` deletes first.
#   - **A `.sha256` sidecar per asset**, so a `.pext` pulled off a release page can be verified
#     (`sha256sum -c punktfunk-sync.pext.sha256`) rather than trusted.
#
# Env (Gitea Actions sets the first two automatically):
#   GITHUB_SERVER_URL   e.g. https://git.unom.io
#   GITHUB_REPOSITORY   e.g. unom/punktfunk-plugin-playnite
#   GITEA_TOKEN         a PAT with **write:repository** scope. ⚠ The npm publish in this workflow
#                       only needs `write:package`; a token carrying just that will 403 on the
#                       release-asset POST while every other step stays green.
#
# Requires: curl + python3.

_gitea_api() { printf '%s/api/v1/repos/%s' "${GITHUB_SERVER_URL:?}" "${GITHUB_REPOSITORY:?}"; }

# Read the TOP-LEVEL "id" only — a string-grep would trip over nested author.id / assets[].id.
_json_id() { python3 -c 'import json,sys;print(json.load(sys.stdin).get("id",""))' 2>/dev/null; }
_json_asset_id() {
  python3 -c 'import json,sys
want=sys.argv[1]
for a in json.load(sys.stdin):
    if a.get("name")==want:
        print(a.get("id",""));break' "$1" 2>/dev/null
}
_urlencode() { python3 -c 'import urllib.parse,sys;print(urllib.parse.quote(sys.argv[1],safe=""))' "$1"; }

# ensure_release TAG NAME BODY_FILE
#   Idempotently create (or fetch) the release for TAG; prints its numeric id on stdout.
#   A tag carrying a `-` suffix (v0.5.0-rc1) is marked prerelease, which keeps it out of
#   Gitea's `/releases/latest` — the URL the plugin's console UI links people to.
ensure_release() {
  local tag="${1:?tag}" name="${2:?name}" body_file="${3:-}"
  local api payload id prerelease=false
  case "$tag" in *-*) prerelease=true ;; esac
  api="$(_gitea_api)"
  # Built with python3 so a multi-line, quote-bearing body is JSON-escaped correctly.
  payload=$(TAG="$tag" NAME="$name" PRERELEASE="$prerelease" BODY_FILE="$body_file" python3 - <<'PY'
import json, os
d = {"tag_name": os.environ["TAG"], "name": os.environ["NAME"],
     "prerelease": os.environ["PRERELEASE"] == "true"}
bf = os.environ.get("BODY_FILE") or ""
if bf and os.path.exists(bf):
    with open(bf, encoding="utf-8") as f:
        d["body"] = f.read()
print(json.dumps(d))
PY
)
  # Create, else fetch by tag. Either path MUST yield an id, so a 401/scope problem cannot
  # masquerade as a successful no-op.
  id=$(curl -fsS -X POST "$api/releases" \
         -H "Authorization: token ${GITEA_TOKEN:?}" -H 'Content-Type: application/json' \
         -d "$payload" 2>/dev/null | _json_id || true)
  if [ -z "$id" ]; then
    id=$(curl -fsS "$api/releases/tags/$tag" \
           -H "Authorization: token ${GITEA_TOKEN:?}" 2>/dev/null | _json_id || true)
  fi
  if [ -z "$id" ]; then
    echo "gitea-release: could not create or find a release for tag '$tag'" >&2
    return 1
  fi
  printf '%s' "$id"
}

# _put_asset RELEASE_ID FILE NAME — delete any same-named asset, then POST. See the 409 note above.
_put_asset() {
  local rid="$1" file="$2" name="$3"
  local api existing
  api="$(_gitea_api)"
  existing=$(curl -fsS "$api/releases/$rid/assets" \
               -H "Authorization: token ${GITEA_TOKEN:?}" 2>/dev/null \
             | _json_asset_id "$name" || true)
  if [ -n "$existing" ]; then
    curl -fsS -o /dev/null -X DELETE "$api/releases/$rid/assets/$existing" \
      -H "Authorization: token ${GITEA_TOKEN:?}" || true
  fi
  curl -fsS -o /dev/null -X POST "$api/releases/$rid/assets?name=$(_urlencode "$name")" \
    -H "Authorization: token ${GITEA_TOKEN:?}" \
    -F "attachment=@$file"
  echo "gitea-release: uploaded '$name' -> release $rid"
}

# python3 rather than sha256sum — already a hard dependency here, and one spelling on every runner.
_sha256() {
  python3 - "$1" <<'PY'
import hashlib, sys
h = hashlib.sha256()
with open(sys.argv[1], "rb") as f:
    for chunk in iter(lambda: f.read(1 << 20), b""):
        h.update(chunk)
print(h.hexdigest())
PY
}

# upsert_asset RELEASE_ID FILE [NAME] — attach FILE plus its `<NAME>.sha256` sidecar.
upsert_asset() {
  local rid="${1:?release id}" file="${2:?file}" name="${3:-}"
  local sums
  [ -n "$name" ] || name="$(basename "$file")"
  [ -f "$file" ] || { echo "gitea-release: asset file not found: $file" >&2; return 1; }
  _put_asset "$rid" "$file" "$name"
  case "$name" in *.sha256) return 0 ;; esac
  # `sha256sum -c` wants "<digest>  <filename>" with the filename as DOWNLOADED, i.e. the asset name.
  sums="$(mktemp)"
  printf '%s  %s\n' "$(_sha256 "$file")" "$name" > "$sums"
  if _put_asset "$rid" "$sums" "$name.sha256"; then rm -f "$sums"; else rm -f "$sums"; return 1; fi
}
