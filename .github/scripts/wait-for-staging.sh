#!/usr/bin/env bash
# Waits for the latest staging run on develop and exits with its result.
set -euo pipefail

run_id=$(gh run list --workflow staging.yml --branch develop --limit 1 --json databaseId --jq '.[0].databaseId // empty')

if [[ -z "$run_id" ]]; then
  echo "::error::Staging has never run on develop."
  exit 1
fi

gh run watch "$run_id" --interval 30 --exit-status > /dev/null
