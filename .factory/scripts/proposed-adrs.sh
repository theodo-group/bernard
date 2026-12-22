#!/usr/bin/env bash
set -euo pipefail

if [ -e docs/adr ] || [ -n "$(git ls-files docs/adr)" ]; then
  git add -A -- docs/adr
fi
if ! git diff --cached --quiet; then
  git commit -q -m "docs(adr): write the ADRs of the plan"
  git push -q origin HEAD
fi

proposed=''
for adr in docs/adr/*.md; do
  if [ -f "$adr" ] && grep -q '^Proposed · ' "$adr"; then
    proposed="${proposed:+$proposed, }$adr"
  fi
done
if [ -z "$proposed" ]; then
  exit 0
fi
printf '%s\n' "{\"failureClass\":\"adr-proposed\",\"error\":\"a human accepts the Proposed ADRs at adr-review: $proposed\"}" >"$BERNARD_HANDOFF_DIR/result.json"
exit 1
