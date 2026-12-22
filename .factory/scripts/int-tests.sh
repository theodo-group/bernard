#!/usr/bin/env bash
set -euo pipefail

log=tmp/factory/int-tests.log
mkdir -p "$(dirname "$log")"
if NO_COLOR=1 pnpm test:int 2>&1 | tee "$log"; then
  exit 0
fi
printf '%s\n' "{\"failureClass\":\"ci-red\",\"error\":\"pnpm test:int is red on the feature's branch: its output is in $log\",\"handoff\":{\"failedChecks\":[{\"name\":\"pnpm test:int\",\"state\":\"FAILURE\",\"link\":\"\"}]}}" >"$BERNARD_HANDOFF_DIR/result.json"
exit 1
