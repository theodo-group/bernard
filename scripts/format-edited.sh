#!/usr/bin/env bash
set -uo pipefail
command -v jq >/dev/null || exit 0
file="$(jq -r '.tool_input.file_path // empty')"
[ -n "$file" ] && [ -f "$file" ] || exit 0
root="$(git -C "$(dirname "$file")" rev-parse --show-toplevel 2>/dev/null)" || exit 0
biome="$root/node_modules/.bin/biome"
[ -x "$biome" ] || exit 0
cd "$root" && "$biome" check --write --no-errors-on-unmatched --files-ignore-unknown=true "$file" >/dev/null 2>&1
exit 0
