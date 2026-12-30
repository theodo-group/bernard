#!/usr/bin/env bash
# Shows the sync hook (IDR overlay-and-harness-rendering): in a scratch Claude Code project, runs the PostToolUse command `bernard sync` wrote
# in .claude/settings.json as Claude Code does after an edit, the edit's payload on stdin. Needs neither Coder nor a
# token.
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/../env.sh"

project="$(mktemp -d)"
trap 'rm -rf "$project"' EXIT
bernard=(node "$REPO_DIR/packages/cli/src/bin.ts")
"${bernard[@]}" init --cwd "$project" --harness claude-code --forge github --name "Hook demo" >/dev/null
"${bernard[@]}" sync --cwd "$project" >/dev/null
command="$(jq -r '.hooks.PostToolUse[] | select(.matcher == "Edit|Write|MultiEdit|NotebookEdit") | .hooks[0].command' "$project/.claude/settings.json")"
config="$project/.factory/factory.config.ts"
pipelines="$project/.factory/pipelines.ts"
skill="$project/.claude/skills/plan/SKILL.md"

fail() {
  echo "✗ $1" >&2
  exit 1
}

change() {
  local file="$1"
  shift
  cp "$file" "$file.bak"
  for expression in "$@"; do
    cp "$file" "$file.before"
    sed -i.sed -e "$expression" "$file" && rm "$file.sed"
    ! cmp -s "$file" "$file.before" || fail "\`$expression\` changes nothing in ${file#"$project/"}: update this demo"
  done
  rm "$file.before"
}

edit() {
  jq -n --arg file "$1" '{hook_event_name: "PostToolUse", tool_name: "Edit", tool_input: {file_path: $file}}' |
    CLAUDE_PROJECT_DIR="$project" sh -c "$command"
}

refused() {
  local status=0
  edit "$1" 2>"$project/reason" || status=$?
  sed 's/^/    /' "$project/reason"
  echo "    exit $status"
  [ "$status" -eq 2 ] || fail "the hook exits $status, not 2"
  grep -q "$2" "$project/reason" || fail "the reason does not name \`$2\`"
}

echo "==> .claude/settings.json runs, after each edit:"
echo "    $command"

echo "==> bernard is not installed in .factory/: an edit of the pipelines goes through, nothing synced"
change "$pipelines" 's/Plan a feature with the developer/Plan a feature with the team/'
edit "$pipelines" || fail "the hook exits $?, not 0"
! grep -q 'with the team' "$skill" || fail "the plan skill is synced, with no bernard installed"
echo "    exit 0, the plan skill is unchanged"

echo "==> bernard installed: the same edit syncs the skills"
mkdir -p "$project/.factory/node_modules/.bin"
printf '#!/bin/sh\nexec node "%s" "$@"\n' "$REPO_DIR/packages/cli/src/bin.ts" >"$project/.factory/node_modules/.bin/bernard"
chmod +x "$project/.factory/node_modules/.bin/bernard"
edit "$pipelines" | sed 's/^/    /'
grep -q 'with the team' "$skill" || fail "the plan skill does not say \`with the team\`"
echo "    the plan skill names it: with the team"

echo "==> a step with no prompt in .factory/pipelines.ts: exit 2, the reason goes to the session"
change "$pipelines" "s/start: 'plan'/start: 'scope'/" "s/plan: interactive(/scope: { onPass: 'plan' }, &/"
refused "$pipelines" 'steps.scope'
mv "$pipelines.bak" "$pipelines"

echo "==> an edit outside .factory/ starts no sync"
printed="$(edit "$project/src/index.ts")" || fail "the hook exits $?, not 0"
[ -z "$printed" ] || fail "the hook prints: $printed"
echo "    exit 0, nothing printed"

echo "==> an edit that breaks the overlay: exit 2, the reason goes to the session"
change "$config" 's/^  slots,/  slots: { ...slots, no: { such: "slot" } },/'
refused "$config" 'no such slot'
