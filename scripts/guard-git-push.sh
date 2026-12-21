#!/bin/sh
cmd=$(jq -r '.tool_input.command // ""')
push=$(printf '%s' "$cmd" | grep -oE '\bgit\b[^;&|]*\bpush\b[^;&|]*') || exit 0
if printf '%s' "$push" | grep -qE '(\s-u\b|--set-upstream)' && printf '%s' "$push" | grep -qE '\s[^ -][^ ]*:[^ ]+'; then
  echo "Blocked: 'git push -u <src>:<dst>' sets the current branch's upstream to <dst>. Create the branch locally instead: git switch -c <name> && git push -u origin <name>" >&2
  exit 2
fi
