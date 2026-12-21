#!/usr/bin/env bash
# Shows the app's two named pipelines (ADR-0045), declared in `.factory/pipelines.ts` beside its config: runs the
# loader's tests of that file, draws each pipeline under its name, then runs the CLI's tests of `bernard run
# --pipeline`, which records the pipeline's name in the feature's record and in the run's trace. Needs neither Coder
# nor a token. `replay.sh --pipeline bugfix` then runs the second one for real, and the viewer's run
# header names it.
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/env.sh"
cd "$REPO_DIR"

echo "==> the app declares its pipelines, its segments and its handoffs in demo/app/.factory/pipelines.ts, and its config none"
grep -nE "^  [a-z-]+: \{|^    [a-z-]+: \{|definePipelines" demo/app/.factory/pipelines.ts
! grep -nE "pipelines:|segments:|handoffs:" demo/app/.factory/factory.config.ts

echo "==> bernard loads the pipelines file with the config, as one config, and refuses pipelines, segments or handoffs left in the config"
pnpm vitest run packages/cli/src/config.test.ts -t 'pipelines in their own file'

echo "==> the app declares feature (the default) and bugfix, which calls the same global review segment"
node packages/cli/src/bin.ts pipeline --cwd demo/app | grep -E '^## `|^#### `'

echo "==> each pipeline declares its upstream: an interactive plan step, then the tickets step, which reaches DELIVER"
sed -n '/^      upstream: {/,/^      },/p' demo/app/.factory/pipelines.ts | sed 's/^/    /'

echo "==> each pipeline's description names the skill its tickets step runs: tickets for feature, bugfix-tickets for bugfix"
node packages/cli/src/bin.ts pipeline --cwd demo/app | grep -E '→ `tickets`'

echo "==> a declared tickets step runs its own skill under the id and the handoff tickets"
pnpm vitest run packages/orchestrator/test/feature-run.test.ts -t 'a pipeline that declares the tickets step'

echo "==> bernard run --pipeline names the pipeline, defaults to defaultPipeline, and lists the declared ones when none is chosen"
pnpm vitest run packages/cli/test/bin/pipelines.int.test.ts -t 'named pipelines'
