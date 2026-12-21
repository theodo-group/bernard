#!/usr/bin/env bash
# Appends main's test durations to test-durations.csv on the metrics branch, created orphan on the first run.
# Usage: scripts/record-test-durations.sh <suite>...   (reads tmp/vitest-<suite>.json, writes through tmp/metrics)
set -euo pipefail
cd tmp/metrics
if ! git rev-parse --is-inside-work-tree > /dev/null 2>&1 || [ "$(git rev-parse --show-toplevel)" != "$PWD" ]; then
  cd ../..
  rm -rf tmp/metrics
  git worktree add --orphan -b metrics tmp/metrics
  cd tmp/metrics
fi
git config user.name 'github-actions[bot]'
git config user.email '41898282+github-actions[bot]@users.noreply.github.com'
for attempt in 1 2 3; do
  for suite in "$@"; do
    node ../../scripts/test-durations.ts record --report "../vitest-$suite.json" --suite "$suite" --history test-durations.csv --sha "${GITHUB_SHA:-local}"
  done
  git add test-durations.csv
  git commit --quiet -m "chore(metrics): record the test durations of ${GITHUB_SHA:-local}"
  if git push origin HEAD:metrics; then
    exit 0
  fi
  # Another merge recorded first: start again from its row.
  git fetch --depth=1 origin metrics
  git reset --hard FETCH_HEAD
done
exit 1
