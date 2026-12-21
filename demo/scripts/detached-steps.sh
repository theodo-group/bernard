#!/usr/bin/env bash
# Shows the `tmux` supervisor (ADR-0057), by running the scenarios of the runners' tests on a project whose runner sets
# `supervisor: 'tmux'`: each step runs detached in a `tmux` session of its working copy, its stream in its step folder
# and its lines in the session log; a run killed while a step runs is resumed with `bernard resume`, which rejoins the
# step whose session still runs, reads the outcome of the one that ended meanwhile, each recorded with no crash line,
# and runs again as a crash only the step whose step folder is gone. Without tmux, a run without a terminal runs its
# steps attached, with a warning, and a resume of a step tmux ran is refused until `--restart-attached`. Needs neither
# Coder nor a token. A run interrupted at its terminal takes its attached command step with it.
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/env.sh"

cd "$REPO_DIR"
pnpm exec vitest run --dir packages/cli supervised-steps.int resuming-a-running-step.int tmux-gone-from-the-machine.int supervisor-not-on-the-machine.int interrupting-a-run.int --reporter verbose
