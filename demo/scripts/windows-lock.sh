#!/usr/bin/env bash
# Shows a feature's lock holding on Windows, by running the tests that fake Windows on any machine: a lock's
# holder has its start time read with PowerShell, read once per process, a holder alive whose start time cannot be read
# refuses the lock rather than taking it over, one that ends meanwhile leaves the lock stale, and a run's holder or a
# step's command is stopped with its every process through `taskkill /T /F`. Needs neither Coder, a token nor Windows.
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/env.sh"

cd "$REPO_DIR"
# WARNING: paths, not `lock`: that filter would match `block.int` and the sync lock's tests too.
pnpm exec vitest run --project unit --dir packages/cli src/lock.test src/processes.test --reporter verbose
pnpm exec vitest run --project int --dir packages/cli test/stopping-a-command.int -t 'a command stopped on Windows' --reporter verbose
