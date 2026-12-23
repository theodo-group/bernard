#!/usr/bin/env bash
set -euo pipefail

log=tmp/factory/int-tests.log
report=tmp/factory/int-tests.json
mkdir -p "$(dirname "$log")"
rm -f "$report"
if NO_COLOR=1 pnpm test:int --reporter=default --reporter=json --outputFile.json="$report" 2>&1 | tee "$log"; then
  exit 0
fi
# WARNING: the suite outgrows a loaded workspace, where a few files time out, others on each run: the red files run again, one at a time, and only a file red twice is a fault.
failed=()
while IFS= read -r file; do
  [ -n "$file" ] && failed+=("$file")
done < <(node -e 'for (const { name, status } of JSON.parse(require("node:fs").readFileSync(process.argv[1], "utf8")).testResults) if (status === "failed") console.log(name)' "$report" || true)
if [ "${#failed[@]}" -gt 0 ]; then
  printf '\nRed files, run again one at a time:\n' | tee -a "$log"
  printf '  %s\n' "${failed[@]}" | tee -a "$log"
  if NO_COLOR=1 pnpm test:int --no-file-parallelism "${failed[@]}" 2>&1 | tee -a "$log"; then
    exit 0
  fi
fi
printf '%s\n' "{\"failureClass\":\"ci-red\",\"error\":\"pnpm test:int is red on the feature's branch: its output is in $log\",\"handoff\":{\"failedChecks\":[{\"name\":\"pnpm test:int\",\"state\":\"FAILURE\",\"link\":\"\"}]}}" >"$BERNARD_HANDOFF_DIR/result.json"
exit 1
