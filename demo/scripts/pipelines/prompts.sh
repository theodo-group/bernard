#!/usr/bin/env bash
# Shows the prompts of the agent steps (IDR overlay-and-harness-rendering): the `agent()` calls of the app's pipelines, each naming
# its prompt, a core one of `@theodo/bernard/prompts` or one of its own with params; the slots those prompts read, as
# `bernard slots` lists them; a prompt nobody called and a param its schema refuses, which fail the config's load; a run in a throwaway project whose start line records each agent step's params, or
# `{ freeText: true }` for a text, never the text the session gets; and the drivers' tests of how a session gets its
# prompt and its subagents. Needs neither Coder nor a token, nor a build.
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/../env.sh"
cd "$REPO_DIR"
bernard=(node packages/cli/src/bin.ts)

echo "==> the app's steps: each names its prompt, the core's or its own, the code-review step its subagents, the plan step its skill"
grep -n -E "^import|agent\(|interactive\(" demo/app/.factory/pipelines.ts

echo "==> the app's own prompt: a Zod schema of its params, and a text that reads them and the slots"
grep -n -E "definePrompt|strictObject|maxTickets|slots\." demo/app/.factory/prompts/bugfix-tickets.ts

echo "==> bernard slots: each slot, what to put there, whether the app fills it, and the prompts that read it"
"${bernard[@]}" slots --cwd demo/app

echo "==> bernard slots checks.command: one slot whole, with the default the app replaced"
"${bernard[@]}" slots checks.command --cwd demo/app

echo "==> bernard slots forge.description: a default that follows the project's forge, GitHub's in the app, then GitLab's in a starter"
"${bernard[@]}" slots forge.description --cwd demo/app
"${bernard[@]}" slots forge.description --cwd fixtures/starters/gitlab | grep -F 'https://gitlab.com/<group>/<project>/-/raw/<branch>/<file>'

scratch="$(mktemp -d)"
trap 'rm -rf "$scratch"' EXIT

mkdir -p "$scratch/app" && cp -R demo/app/.factory "$scratch/app/"
sed -i.sed -e "s/agent(implement(), /agent(implement, /" "$scratch/app/.factory/pipelines.ts"
rm "$scratch/app/.factory/pipelines.ts.sed"
echo "==> agent(implement, …), its () forgotten: the config fails to load, naming each step"
status=0
"${bernard[@]}" sync --check --cwd "$scratch/app" >"$scratch/out" 2>&1 || status=$?
sed "s|$scratch|<tmp>|; s/^/    /" "$scratch/out"
echo "    exit $status"
[ "$status" -ne 0 ]

for params in '{ maxTickets: 40 }' '{ maxTicket: 4 }' ''; do
  rm -rf "$scratch/app" && mkdir -p "$scratch/app" && cp -R demo/app/.factory "$scratch/app/"
  sed -i.sed -e "s/bugfixTickets({ maxTickets: 5 })/bugfixTickets($params)/" "$scratch/app/.factory/pipelines.ts"
  rm "$scratch/app/.factory/pipelines.ts.sed"
  echo "==> bugfixTickets($params): the config fails to load, naming the param"
  status=0
  "${bernard[@]}" sync --check --cwd "$scratch/app" >"$scratch/out" 2>&1 || status=$?
  sed "s|$scratch|<tmp>|; s/^/    /" "$scratch/out"
  echo "    exit $status"
  [ "$status" -ne 0 ]
done

node demo/scripts/pipelines/prompts.ts

echo "==> the drivers: Claude Code gets the prompt last, after --, and the subagents with --agents; Copilot inlines both"
pnpm exec vitest run --project unit packages/harness-claude-code/src/driver.test.ts packages/harness-copilot/src/driver.test.ts
