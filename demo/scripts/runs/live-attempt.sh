#!/usr/bin/env bash
# Shows the viewer's last activity and slow badge on a live attempt: runs the tests of the stamped logs, the last
# activity and the badge, then serves the viewer on a throwaway telemetry folder with five past passed attempts of a step
# and a live one running long. Needs neither Coder nor a token, and talks to no model. The first run installs Chromium.
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/../env.sh"

cd "$REPO_DIR"
pnpm --filter @bernard/viewer build >/dev/null
pnpm --filter @bernard/viewer exec playwright install chromium
pnpm exec vitest run --dir packages/viewer feature-page.int --reporter verbose -t 'time of each log line|slow badge'
pnpm exec vitest run --dir packages/viewer step-baselines log-line format
exec node demo/scripts/runs/live-attempt.ts
