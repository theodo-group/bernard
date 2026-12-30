#!/usr/bin/env bash
# Shows the viewer in English and French: serves the viewer on the recorded runs of fixtures/viewer-run/ and opens a
# feature's page in Chromium. A browser that reads Canadian French (fr-CA) gets French, with <html lang="fr">, its
# dates in the French order; one that reads German (de-DE) gets English. FR in the header then turns that page French,
# its text and its dates, without leaving it, and a reload keeps French. Saves a shot of each language in demo/.state/.
# Every claim is asserted. Needs neither Coder nor a token, and talks to no model. The first run installs Chromium.
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/env.sh"

cd "$REPO_DIR"
mkdir -p "$STATE_DIR"
pnpm --filter @bernard/viewer build >/dev/null
compgen -G "${PLAYWRIGHT_BROWSERS_PATH:-/nonexistent}/chromium-*" >/dev/null ||
  pnpm --filter @bernard/viewer exec playwright install chromium
exec node demo/scripts/viewer-languages.ts "$STATE_DIR"
