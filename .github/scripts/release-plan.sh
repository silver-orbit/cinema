#!/usr/bin/env bash
# Plans a release from what staging runs: checks that HEAD is the code staging runs, then prints
# the next version. Usage: release-plan.sh <patch|minor|major>. Needs git tags and gh.
set -euo pipefail

bump=${1:?usage: release-plan.sh <patch|minor|major>}

fail() {
  echo "::error::$1" >&2
  exit 1
}

# The `staging` image of each app is main's code only when main matches the last staging run.
staging_sha=$(gh run list --workflow staging.yml --branch develop --limit 1 --json headSha --jq '.[0].headSha')
git diff --quiet "$staging_sha" HEAD ||
  fail "main is not what staging runs (${staging_sha::7}). Merge develop into main again."

latest=$(git tag --list 'v[0-9]*.[0-9]*.[0-9]*' --sort=-v:refname | head -n 1)
IFS=. read -r major minor patch <<< "${latest:-v0.0.0}"
major=${major#v}

case "$bump" in
  major) version="v$((major + 1)).0.0" ;;
  minor) version="v$major.$((minor + 1)).0" ;;
  patch) version="v$major.$minor.$((patch + 1))" ;;
  *) fail "Unknown bump '$bump'." ;;
esac

echo "${latest:-none} -> $version"
if [[ -n "${GITHUB_OUTPUT:-}" ]]; then
  echo "version=$version" >> "$GITHUB_OUTPUT"
fi
