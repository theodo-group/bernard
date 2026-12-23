#!/usr/bin/env bash
# Runs the lint and the type-check before Claude Code stops, since a file a shell command wrote passes no edit hook.
# Each content of the working tree is checked once, committed or not: a session that changed nothing since then stops at once.
set -uo pipefail
command -v jq >/dev/null || exit 0
root="$(git -C "$(jq -r '.cwd')" rev-parse --show-toplevel 2>/dev/null)" || exit 0
cd "$root" || exit 0
[ -f scripts/hooks/check-before-stop.sh ] && [ -x node_modules/.bin/biome ] || exit 0
[ -n "$(git status --porcelain)" ] || [ -n "$(git rev-list -n 1 HEAD --not --remotes)" ] || exit 0

out="$(mktemp -d)"
trap 'rm -rf "$out"' EXIT
git_dir="$(git rev-parse --absolute-git-dir)"
cp "$git_dir/index" "$out/index"
state="$(export GIT_INDEX_FILE="$out/index" && git add -A && git write-tree)"
checked="$git_dir/checked-before-stop"
[ -z "$state" ] || [ "$(cat "$checked" 2>/dev/null)" != "$state" ] || exit 0

pnpm lint >"$out/lint" 2>&1 &
lint=$!
pnpm typecheck >"$out/typecheck" 2>&1 &
typecheck=$!
red=()
wait "$lint" || red+=(lint)
wait "$typecheck" || red+=(typecheck)
# Warning: only once both checks ended: an interrupted one would count as passed.
printf '%s\n' "$state" >"$checked"
[ ${#red[@]} -gt 0 ] || exit 0
{
  for name in "${red[@]}"; do
    echo "\`pnpm $name\` fails:"
    tail -c 8000 "$out/$name"
  done
  echo "Fix what your changes broke. When the change is not yours, or you may not write here, say so and stop."
} >&2
exit 2
