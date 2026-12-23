#!/usr/bin/env bash
# Shows this repo's `docs-demo` graph. It draws the graph with `bernard pipeline` and fails unless `verify` and
# `proofread` are lanes of one `review` state, then runs the test of the `verify` script on fakes. It needs neither
# Coder nor a token, and has no test of its own: it fails by itself when its claim is false. `docs-demo.sh <project>`
# checks another copy.
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/../env.sh"
project="$(cd "${1:-$REPO_DIR}" && pwd)"
cd "$REPO_DIR"

bernard=(node "$REPO_DIR/packages/cli/src/bin.ts")
scratch="$(mktemp -d)"
trap 'rm -rf "$scratch"' EXIT

echo "==> the tickets step routes on the descriptions of the ticket and docs-demo graphs"
grep -n -A2 -E "^ +(ticket|'docs-demo'): \{" "$project/.factory/pipelines.ts"

echo "==> bernard pipeline draws the docs-demo graph: write, then verify and proofread as lanes of one review state"
"${bernard[@]}" pipeline --cwd "$project" | sed -n '/^#### `docs-demo`/,/^### /p' >"$scratch/graph.md"
if ! grep -E '^\| `review`, runs `verify`, `proofread` at once \|' "$scratch/graph.md"; then
  echo "the docs-demo graph has no review step running verify and proofread at once" >&2
  exit 1
fi
lanes="$(sed -n '/^  state "review" as .* {$/,/^  }$/p' "$scratch/graph.md")"
for lane in 'verify (command)' proofread; do
  if ! grep -q "^    state \"$lane\" as " <<<"$lanes"; then
    echo "the review state of the docs-demo graph has no $lane lane" >&2
    exit 1
  fi
  echo "    lane of review: $lane"
done

echo "==> verify runs every check and demo even after a failure, and leaves a demo whose needs are missing not run"
pnpm exec vitest run --project int packages/cli/test/repo/verify-script.int.test.ts --reporter verbose
