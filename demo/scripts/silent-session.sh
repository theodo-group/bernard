#!/usr/bin/env bash
# Shows how a run stops a session that stays silent, by running the scenarios of the runners' tests: a session that
# writes nothing for the pipeline's `maxSilence` is stopped, and its step crashes with `the session wrote nothing for
# <duration>` and runs again; on Coder, a dropped `coder ssh` only delays a poll of the step's session, and an earlier
# attempt's session is stopped before the next one starts, and a jump of the wall clock, such as a machine that slept,
# is not silence. Needs neither Coder nor a token.
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/env.sh"

cd "$REPO_DIR"
pnpm exec vitest run --dir packages/cli process.int coder-sessions-stuck.int stall.int -t 'idle timeout|stuck sessions|stays silent' --reporter verbose
