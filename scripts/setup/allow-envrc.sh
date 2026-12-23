#!/usr/bin/env bash
# Has direnv load this checkout's .envrc, on each `pnpm install` (the `prepare` script). Never fails the install.
set -uo pipefail
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
if command -v direnv >/dev/null; then
  direnv allow "$root" || true
elif [ -z "${CI:-}" ] && [ -z "${GITHUB_TRACKER_REPO:-}" ]; then
  echo "direnv is not installed, so bernard runs without this repo's variables: see \"Set this repo's variables\" in CONTRIBUTING.md." >&2
fi
exit 0
