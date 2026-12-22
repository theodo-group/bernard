#!/usr/bin/env bash
# Shows the ADR review detour of this repo's `feature` upstream. It draws the upstream with `bernard pipeline` and fails
# unless it holds `proposed-adrs`, `adr-review`, `adr-sync` and `accept-adrs`, then runs the integration test of the
# detour on fakes. It needs neither Coder nor a token, and has no test of its own: it fails by itself when its claim is
# false. `adr-review.sh <project>` checks another copy.
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/env.sh"
project="$(cd "${1:-$REPO_DIR}" && pwd)"
cd "$REPO_DIR"

bernard=(node "$REPO_DIR/packages/cli/src/bin.ts")
scratch="$(mktemp -d)"
trap 'rm -rf "$scratch"' EXIT

echo "==> bernard pipeline draws the feature upstream: plan, then a detour through adr-review when an ADR is Proposed"
"${bernard[@]}" pipeline --cwd "$project" --pipeline feature | sed -n '/^### Feature/,/^### /p' >"$scratch/upstream.md"
for step in proposed-adrs adr-review adr-sync--pull accept-adrs; do
  if ! grep -F "| \`$step\`" "$scratch/upstream.md"; then
    echo "the feature upstream has no step $step" >&2
    exit 1
  fi
done

echo "==> a Proposed ADR waits at adr-review, approving it accepts it on origin, a change request runs plan again"
pnpm exec vitest run --project int packages/cli/test/adr-detour.int.test.ts --reporter verbose
