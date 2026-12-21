#!/usr/bin/env bash
# Shows the sync hook (ADR-0053): in a scratch Claude Code project, runs the PostToolUse command `bernard sync` wrote
# in .claude/settings.json as Claude Code does after an edit, the edit's payload on stdin. Needs neither Coder nor a
# token.
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/env.sh"

project="$(mktemp -d)"
trap 'rm -rf "$project"' EXIT
bernard=(node "$REPO_DIR/packages/cli/src/bin.ts")
"${bernard[@]}" init --cwd "$project" --harness claude-code --forge github --name "Hook demo" >/dev/null
"${bernard[@]}" sync --cwd "$project" >/dev/null
command="$(jq -r '.hooks.PostToolUse[] | select(.matcher == "Edit|Write|MultiEdit|NotebookEdit") | .hooks[0].command' "$project/.claude/settings.json")"
slot="$project/.factory/slots/checks.command.md"

edit() {
  jq -n --arg file "$1" '{hook_event_name: "PostToolUse", tool_name: "Edit", tool_input: {file_path: $file}}' |
    CLAUDE_PROJECT_DIR="$project" sh -c "$command"
}

echo "==> .claude/settings.json runs, after each edit:"
echo "    $command"

echo "==> bernard is not installed in .factory/: an edit of a slot goes through, nothing synced"
echo '`pnpm check:edited`' >"$slot"
edit "$slot" && echo "    exit $?"
grep -c 'pnpm check:edited' "$project/.claude/skills/validate/SKILL.md" | sed 's/^/    the validate skill names it: /' || true

echo "==> bernard installed: the same edit syncs the skills"
mkdir -p "$project/.factory/node_modules/.bin"
printf '#!/bin/sh\nexec node "%s" "$@"\n' "$REPO_DIR/packages/cli/src/bin.ts" >"$project/.factory/node_modules/.bin/bernard"
chmod +x "$project/.factory/node_modules/.bin/bernard"
edit "$slot" | sed 's/^/    /'
grep -o 'pnpm check:edited' "$project/.claude/skills/validate/SKILL.md" | head -1 | sed 's/^/    the validate skill names it: /'

echo "==> an edit of .factory/pipelines.ts syncs as one of the config does: a step whose skill nothing provides exits 2"
pipelines="$project/.factory/pipelines.ts"
cp "$pipelines" "$pipelines.bak"
sed -i.sed -e "s/start: 'plan'/start: 'scope'/" -e "s/plan: {/scope: { onPass: 'plan' }, &/" "$pipelines" && rm "$pipelines.sed"
status=0
edit "$pipelines" 2>"$project/reason" || status=$?
sed 's/^/    /' "$project/reason"
echo "    exit $status"
mv "$pipelines.bak" "$pipelines"

echo "==> an edit outside .factory/ starts no sync"
edit "$project/src/index.ts" && echo "    exit $?, nothing printed"

echo "==> an edit that breaks the overlay: exit 2, the reason goes to the session"
echo 'x' >"$project/.factory/slots/no.such.slot.md"
status=0
edit "$project/.factory/slots/no.such.slot.md" 2>"$project/reason" || status=$?
sed 's/^/    /' "$project/reason"
echo "    exit $status"
