#!/usr/bin/env bash
# Follows the demo's runs in the browser: `bernard view` on the app, from the package the replay installed in it,
# serves the viewer that package ships and reads the runs through the app's telemetry, in demo/runs/ (ADR-0035).
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/env.sh"

bernard="$STATE_DIR/app/.factory/node_modules/.bin/bernard"
[ -x "$bernard" ] || { echo "✗ no app to follow: run demo/scripts/replay.sh first" >&2; exit 1; }
[ -s "$COPILOT_TOKEN_FILE" ] && export "COPILOT_GITHUB_TOKEN=$(cat "$COPILOT_TOKEN_FILE")"
# The viewer's actions read the records with its own environment: a MongoDB records adapter needs its URI there.
if grep -q "records: { type: 'mongodb'" "$STATE_DIR/app/.factory/factory.config.ts"; then
  export BERNARD_RECORDS_MONGODB_URI="$MONGO_URI"
fi
# Warning: a launch from the viewer must never move the board a contributor's shell names, such as this repo's .envrc.
unset GITHUB_TRACKER_REPO GITHUB_TRACKER_PROJECT
exec "$bernard" view --cwd "$STATE_DIR/app" "$@"
