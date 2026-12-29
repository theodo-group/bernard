#!/usr/bin/env bash
# Shows that the review bundle carries every file whatever its name (#100): builds a scratch repository with the
# ticket's seven files, a tab, a quote, a line break, a leading space, an accent and `src/[a].ts` beside `src/a.ts`,
# runs `bernard review-bundle` on the working tree and on a range, and fails unless the 7 files are reviewable and
# `src/[a].ts` shows its one changed line. Needs neither Coder nor a token.
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/../env.sh"

bernard=(node "$REPO_DIR/packages/cli/src/bin.ts")
scratch="$(mktemp -d)"
trap 'rm -rf "$scratch"' EXIT

repo="$scratch/repo"
mkdir -p "$repo/src"
git_=(git -C "$repo" -c user.name=Demo -c user.email=demo@example.com)
"${git_[@]}" init -q
printf 'quote before\n' >"$repo/quo\"te.ts"
printf 'tab before\n' >"$repo/tab"$'\t'"name.ts"
printf 'accent before\n' >"$repo/café.ts"
printf 'alpha\nbeta\n' >"$repo/src/[a].ts"
printf 'one\n' >"$repo/src/a.ts"
"${git_[@]}" add -A
"${git_[@]}" commit -qm start
"${git_[@]}" tag start
printf 'lead after\n' >"$repo/ lead \"q\".ts"
printf 'break after\n' >"$repo/line"$'\n'"break.ts"
printf 'quote after\n' >"$repo/quo\"te.ts"
printf 'tab after\n' >"$repo/tab"$'\t'"name.ts"
printf 'accent after\n' >"$repo/café.ts"
printf 'alpha\nBETA\n' >"$repo/src/[a].ts"
printf 'uno\n' >"$repo/src/a.ts"

check() {
  local scope="$1" bundle="$scratch/bundle.md" errors="$scratch/stderr.txt"
  echo "==> bernard review-bundle --scope $scope"
  "${bernard[@]}" review-bundle --repo "$repo" --scope "$scope" >"$bundle" 2>"$errors"
  grep -E '^- (Files|Reviewable files):' "$bundle" | sed 's/^/    /'
  grep -E '^[0-9]+\. ' "$bundle" | sed 's/^/    /'
  grep -qx -- '- Files: 7 (2 added, 5 modified)' "$bundle" || { echo "✗ expected 7 files" >&2; exit 1; }
  grep -qx -- '- Reviewable files: 7, with 8 content lines' "$bundle" || {
    echo "✗ expected 7 reviewable files out of 7" >&2
    exit 1
  }
  grep -qxE -- '[0-9]+\. M src/\[a\]\.ts \(1 changed line\(s\)\)' "$bundle" || {
    echo "✗ expected src/[a].ts to show one changed line" >&2
    exit 1
  }
  if grep -q 'fatal:' "$errors"; then
    echo "✗ git failed:" >&2
    cat "$errors" >&2
    exit 1
  fi
  echo "    ✓ 7 of 7 files reviewable, and src/[a].ts shows its one changed line"
}

check working-tree
"${git_[@]}" add -A
"${git_[@]}" commit -qm change
check start..HEAD
