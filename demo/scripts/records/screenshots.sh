#!/usr/bin/env bash
# Shows the screenshots of the viewer that CI keeps current in docs/assets/screenshots/: serves the viewer on the
# trimmed recorded run of fixtures/viewer-run/, drives Chromium through it into a temp folder and prints each PNG's
# size. Needs neither Coder nor a token, and talks to no model. The first run installs Chromium.
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/../env.sh"

cd "$REPO_DIR"
out="$(mktemp -d)"
trap 'rm -rf "$out"' EXIT
pnpm --filter @bernard/viewer build >/dev/null
compgen -G "${PLAYWRIGHT_BROWSERS_PATH:-/nonexistent}/chromium-*" >/dev/null ||
  pnpm --filter @bernard/viewer exec playwright install chromium
node packages/viewer/screenshots/shoot.ts --out "$out" >/dev/null
for png in "$out"/*.png; do
  echo "$(basename "$png"): $(wc -c <"$png") bytes"
done
