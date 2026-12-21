#!/usr/bin/env bash
# Shows the prompts of the agent steps (ADR-0078, ADR-0079): the `agent()` calls of the app's pipelines, each naming
# its prompt, a core one of `@theodo/bernard/prompts` or one of its own with params; a param its schema refuses,
# which fails the config's load; a run in a throwaway project whose start line records each agent step's params, or
# `{ freeText: true }` for a text, never the text the session gets; and the drivers' tests of how a session gets its
# prompt and its subagents. Needs neither Coder nor a token, nor a build.
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/env.sh"
cd "$REPO_DIR"
bernard=(node packages/cli/src/bin.ts)

echo "==> the app's agent steps: each names its prompt, the core's or its own, and the code-review step its subagents"
grep -n -E "^import|agent\(" demo/app/.factory/pipelines.ts

echo "==> the app's own prompt: a Zod schema of its params, and a text that reads them and the slots"
grep -n -E "definePrompt|strictObject|maxTickets|slots\." demo/app/.factory/prompts/bugfix-tickets.ts

echo "==> the core's slots the app fills in its factory.config.ts, and the skill it declares for humans"
awk '/^  (slots|skills): \{/ { block = 1 } block && /^  [a-z]+: |^    [a-z]+: |definePrompt/ { printf "%d:%s\n", NR, $0 } /^  },/ { block = 0 }' demo/app/.factory/factory.config.ts

scratch="$(mktemp -d)"
trap 'rm -rf "$scratch"' EXIT
for params in '{ maxTickets: 40 }' '{ maxTicket: 4 }' ''; do
  rm -rf "$scratch/app" && mkdir -p "$scratch/app" && cp -R demo/app/.factory "$scratch/app/"
  sed -i.sed -e "s/bugfixTickets({ maxTickets: 4 })/bugfixTickets($params)/" "$scratch/app/.factory/pipelines.ts"
  rm "$scratch/app/.factory/pipelines.ts.sed"
  echo "==> bugfixTickets($params): the config fails to load, naming the param"
  status=0
  "${bernard[@]}" sync --check --cwd "$scratch/app" >"$scratch/out" 2>&1 || status=$?
  sed "s|$scratch|<tmp>|; s/^/    /" "$scratch/out"
  echo "    exit $status"
  [ "$status" -ne 0 ]
done

node demo/scripts/prompts.ts

echo "==> the drivers: Claude Code gets the prompt last, after --, and the subagents with --agents; Copilot inlines both"
pnpm exec vitest run --project unit packages/harness-claude-code/src/driver.test.ts packages/harness-copilot/src/driver.test.ts
