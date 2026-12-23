#!/usr/bin/env bash
# Shows the sync hook (ADR-0053): in a scratch Claude Code project, runs the PostToolUse command `bernard sync` wrote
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

edit() {
  jq -n --arg file "$1" '{hook_event_name: "PostToolUse", tool_name: "Edit", tool_input: {file_path: $file}}' |
    CLAUDE_PROJECT_DIR="$project" sh -c "$command"
}

echo "==> .claude/settings.json runs, after each edit:"
echo "    $command"

echo "==> bernard is not installed in .factory/: an edit of the config goes through, nothing synced"
sed -i.sed -e 's/Plan a feature with the developer/Plan a feature with the team/' "$config" && rm "$config.sed"
edit "$config" && echo "    exit $?"
grep -c 'with the team' "$project/.claude/skills/plan/SKILL.md" | sed 's/^/    the plan skill names it: /' || true

echo "==> bernard installed: the same edit syncs the skills"
mkdir -p "$project/.factory/node_modules/.bin"
printf '#!/bin/sh\nexec node "%s" "$@"\n' "$REPO_DIR/packages/cli/src/bin.ts" >"$project/.factory/node_modules/.bin/bernard"
chmod +x "$project/.factory/node_modules/.bin/bernard"
edit "$config" | sed 's/^/    /'
grep -o 'with the team' "$project/.claude/skills/plan/SKILL.md" | head -1 | sed 's/^/    the plan skill names it: /'

echo "==> an edit of .factory/pipelines.ts syncs as one of the config does: a step with no prompt exits 2"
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
sed -i.sed -e 's/  slots: {/  slots: { no: { such: "slot" },/' "$config" && rm "$config.sed"
status=0
edit "$config" 2>"$project/reason" || status=$?
sed 's/^/    /' "$project/reason"
echo "    exit $status"
