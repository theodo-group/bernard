#!/usr/bin/env bash
# Shows that a run's trace outlives its workspace (IDR telemetry-and-viewer): drives a run in a throwaway project on a fake `coder`, as if
# hosted in its feature's workspace, with the branch telemetry adapter. Once delivered, `bernard/runs` on the remote holds the
# run's trace ending with `run.end` `done` and no attempt log, the fake `coder` deletes `<feature>-plan` only after the run's
# process has exited, and `bernard view` lists the run done (delivered) from the branch once its local copy is cut before `run.end`.
# Every claim is asserted. Needs neither Coder nor a token.
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/../env.sh"

cd "$REPO_DIR"
pnpm build >/dev/null
exec node demo/scripts/records/run-archive.ts "$@"
