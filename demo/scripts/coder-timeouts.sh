#!/usr/bin/env bash
# Shows the cap on the calls the Coder run host makes: on a fake `coder` whose `coder ssh` never answers, each
# call to the workspace times out after the cap, 1 s there, 60 s by default, and the launch is refused naming the
# workspace and `coder restart <workspace> --yes`, with no `coder ssh` left running. The follow of `attach` outlasts
# the cap. Needs neither Coder nor a token.
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/env.sh"
cd "$REPO_DIR"

pnpm --filter @bernard/cli exec vitest run test/coder-run-host-timeouts.int.test.ts --reporter verbose
