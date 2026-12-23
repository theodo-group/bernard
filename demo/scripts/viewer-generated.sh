#!/usr/bin/env bash
# Shows the Nouveau run card of the viewer on a pipeline whose feature Bernard generates: serves the viewer on the
# recorded run of fixtures/viewer-run/, whose actions declare `feature` and `maintenance`, picks `maintenance` in
# Chromium, prints the Feature field disabled with the placeholder "généré par Bernard", Repartir de zéro disabled and
# Lancer enabled, and saves a screenshot in demo/.state/. Needs neither Coder nor a token, and talks to no model. The
# first run installs Chromium.
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/env.sh"

cd "$REPO_DIR"
mkdir -p "$STATE_DIR"
pnpm --filter @bernard/viewer build >/dev/null
compgen -G "${PLAYWRIGHT_BROWSERS_PATH:-/nonexistent}/chromium-*" >/dev/null ||
  pnpm --filter @bernard/viewer exec playwright install chromium
exec node demo/scripts/viewer-generated.ts "$STATE_DIR/viewer-generated.png"
