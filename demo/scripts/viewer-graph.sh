#!/usr/bin/env bash
# Shows this repo's `viewer` graph. It draws the graph with `bernard pipeline` and fails unless `code-review` and
# `ui-review` are lanes of one `review` state that `screenshots` follows, checks that the feature's pull request shows
# the screenshots and that `docs/github.md` names their branch, then runs the test of the `screenshots` script on a
# bare local `origin`. It needs neither Chromium, Coder nor a token, and has no test of its own: it fails by itself
# when its claim is false. `viewer-graph.sh <project>` checks another copy.
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/env.sh"
project="$(cd "${1:-$REPO_DIR}" && pwd)"
cd "$REPO_DIR"

bernard=(node "$REPO_DIR/packages/cli/src/bin.ts")
scratch="$(mktemp -d)"
trap 'rm -rf "$scratch"' EXIT

echo "==> the tickets step routes on the descriptions of the ticket and viewer graphs"
grep -n -A2 -E "^ +(ticket|viewer): \{" "$project/.factory/pipelines.ts"

echo "==> bernard pipeline draws the viewer graph: code-review and ui-review as lanes of one review state, then screenshots"
"${bernard[@]}" pipeline --cwd "$project" | sed -n '/^#### `viewer`/,/^#### `/p' >"$scratch/graph.md"
if ! grep -E '^\| `review`, runs `code-review`, `ui-review` at once \| [^|]* \| `screenshots` \| `apply-review` \|' "$scratch/graph.md"; then
  echo "the viewer graph has no review step running code-review and ui-review at once, followed by screenshots" >&2
  exit 1
fi
lanes="$(sed -n '/^  state "review" as .* {$/,/^  }$/p' "$scratch/graph.md")"
for lane in code-review ui-review; do
  if ! grep -q "^    state \"$lane\" as " <<<"$lanes"; then
    echo "the review state of the viewer graph has no $lane lane" >&2
    exit 1
  fi
  echo "    lane of review: $lane"
done
if ! grep -qE '^  ticket_viewer_review --> ticket_viewer_screenshots : passed$' "$scratch/graph.md"; then
  echo "screenshots does not follow the review state of the viewer graph" >&2
  exit 1
fi
echo "    screenshots follows review"

echo "==> the feature's pull request shows the screenshots of assets/<feature>: the slot, and the prepare skill it renders into"
for file in "$project/.factory/slots/feature.screenshots.md" "$project/.claude/skills/prepare/SKILL.md"; do
  if ! grep -qF 'blob/assets/<feature>/<ticket>/<shot>.png?raw=true' "$file"; then
    echo "${file#"$project/"} lacks the feature.screenshots paragraph" >&2
    exit 1
  fi
  echo "    ${file#"$project/"}: holds the feature.screenshots paragraph"
done

echo "==> docs/github.md names assets/<feature>, and no assets/pr-<n> branch"
if grep -n 'assets/pr-' "$project/docs/github.md"; then
  echo "docs/github.md still mentions assets/pr-" >&2
  exit 1
fi
grep -n -F '`assets/<feature>`' "$project/docs/github.md"

echo "==> the screenshots script pushes the PNGs of the latest ui-review to assets/<feature>, one folder per ticket"
pnpm exec vitest run --project int packages/cli/test/screenshots-script.int.test.ts --reporter verbose
