#!/usr/bin/env bash
# Installs the dependencies of a worktree Claude Code just entered, in the background so the session is not blocked.
set -uo pipefail
input="$(cat)"
if ! command -v jq >/dev/null; then
  echo "worktree-setup.sh needs jq to read the hook input: install jq, then run pnpm install in the worktree." >&2
  exit 2
fi
worktree="$(jq -r '.tool_response.worktreePath // .tool_response.path // .cwd' <<<"$input")"
[ -d "$worktree" ] || exit 0
[ -d "$worktree/node_modules" ] && { [ ! -f "$worktree/.factory/pnpm-lock.yaml" ] || [ -d "$worktree/.factory/node_modules" ]; } && exit 0

log="$worktree/.claude/worktree-setup.log"
mkdir -p "$(dirname "$log")"
nohup bash -c '
  cd "$1" && pnpm install --frozen-lockfile --prefer-offline
  if [ -f .factory/pnpm-lock.yaml ]; then pnpm --dir .factory --ignore-workspace install --frozen-lockfile --prefer-offline; fi
' _ "$worktree" >"$log" 2>&1 </dev/null &
echo "Installing dependencies in the background, log: $log" >&2
exit 0
