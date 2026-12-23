#!/usr/bin/env bash
# Formats the file Claude Code just edited, and reports to it what Biome cannot fix: exit 2 hands stderr to the session.
set -uo pipefail
command -v jq >/dev/null || exit 0
file="$(jq -r '.tool_input.file_path // empty')"
[ -n "$file" ] && [ -f "$file" ] || exit 0
root="$(git -C "$(dirname "$file")" rev-parse --show-toplevel 2>/dev/null)" || exit 0
biome="$root/node_modules/.bin/biome"
[ -x "$biome" ] || exit 0
cd "$root" || exit 0
report="$("$biome" check --write --colors=off --diagnostic-level=error --no-errors-on-unmatched --files-ignore-unknown=true "$file" 2>&1)" && exit 0
printf '%s\n' "$report" >&2
exit 2
