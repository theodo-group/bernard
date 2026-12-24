#!/usr/bin/env bash
set -euo pipefail

accepted=''
for adr in docs/adr/*.md; do
  if [ -f "$adr" ] && grep -q '^Proposed · ' "$adr"; then
    # Warning: `-i.bak` rather than `-i`, which BSD sed reads differently from GNU sed.
    sed -i.bak 's/^Proposed · /Accepted · /' "$adr"
    rm "$adr.bak"
    git add -- "$adr"
    accepted="${accepted:+$accepted, }$adr"
  fi
done
if [ -z "$accepted" ]; then
  exit 0
fi
git commit -q --no-verify -m "docs(adr): accept $accepted"
git push -q origin HEAD
