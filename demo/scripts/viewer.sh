#!/usr/bin/env bash
# Follows the demo's runs in the browser: `bernard view` on the app, from the package the replay installed in it,
# serves the viewer that package ships and reads the runs through the app's telemetry, in demo/runs/ (IDR packaging-and-process).
# When the app's config names a tracker, as after `pnpm demo:replay --tracker jira|github|asana`, it starts that
# tracker's stub unless one already serves, and leaves it serving, and gives `bernard view` the variables the replay gives the run:
# Nouveau run lists the stub's open issues, without the ones the replay tracks. Its Pipeline field offers the core's
# `maintenance` and `optimise` too, which disable Feature: Bernard names their feature. viewer-generated.sh checks it.
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/env.sh"
source "$(dirname "${BASH_SOURCE[0]}")/tracker-env.sh"

bernard="$STATE_DIR/app/.factory/node_modules/.bin/bernard"
[ -x "$bernard" ] || { echo "✗ no app to follow: run demo/scripts/replay.sh first" >&2; exit 1; }
[ -s "$COPILOT_TOKEN_FILE" ] && export "COPILOT_GITHUB_TOKEN=$(cat "$COPILOT_TOKEN_FILE")"
# The viewer's actions read the records with its own environment: a MongoDB records adapter needs its URI there.
if grep -q "records: { type: 'mongodb'" "$STATE_DIR/app/.factory/factory.config.ts"; then
  export BERNARD_RECORDS_MONGODB_URI="$MONGO_URI"
fi
tracker="$(tracker_of_config "$STATE_DIR/app/.factory/factory.config.ts")"
export_tracker_env "$tracker"
if [ -z "$tracker" ]; then
  exec "$bernard" view --cwd "$STATE_DIR/app" "$@"
fi
start_tracker_stub "$tracker"
"$bernard" view --cwd "$STATE_DIR/app" "$@"
