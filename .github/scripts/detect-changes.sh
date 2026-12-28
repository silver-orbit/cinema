#!/usr/bin/env bash
# Prints `apps=<json array>` of apps whose files changed between two commits, and
# `all=true` when a shared file changed so every app must be checked.
# Without a usable base (first push, manual run) every app is selected.
set -euo pipefail

if [[ $# -ne 2 ]]; then
  echo "Usage: $0 <base-sha> <head-sha>" >&2
  exit 2
fi

base_sha=$1
head_sha=$2
all=(api payment notification ai web)
apps=()
run_all=false

if [[ -z "$base_sha" || "$base_sha" =~ ^0+$ ]] || ! git cat-file -e "$base_sha^{commit}" 2>/dev/null; then
  apps=("${all[@]}")
  run_all=true
else
  changed_files=$(git diff --name-only --no-renames "$base_sha" "$head_sha")

  if grep -qE '^(\.github/|\.npmrc$|\.nvmrc$|packages/contracts/|\.dockerignore$|package(-lock)?\.json$|turbo\.json$)' <<< "$changed_files"; then
    apps=("${all[@]}")
    run_all=true
  else
    for app in "${all[@]}"; do
      if grep -q "^apps/$app/" <<< "$changed_files"; then
        apps+=("$app")
      elif [[ "$app" != web ]] && grep -q '^packages/backend/' <<< "$changed_files"; then
        apps+=("$app")
      fi
    done
    # The web client is generated from the API spec.
    if grep -qx 'apps/api/openapi.json' <<< "$changed_files" && [[ ! " ${apps[*]} " =~ " web " ]]; then
      apps+=(web)
    fi
  fi
fi

printf 'all=%s\n' "$run_all"
printf 'apps=%s\n' "$(printf '%s\n' "${apps[@]}" | jq -R . | jq -sc 'map(select(length > 0))')"
