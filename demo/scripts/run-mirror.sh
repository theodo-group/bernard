#!/usr/bin/env bash
# Shows the run mirror of `bernard view` copying only what changed: on a fake `coder` and the machine's own `tar` and
# `find`, a first pass copies a workspace's whole runs folder and a second only the file that changed; a run's folder
# whose log alone grew gets its modification time moved forward; and a pass that failed, or whose `find` failed,
# reported as `workspace <name>'s runs were not copied: ...`, is followed by a copy of the whole folder. Needs neither
# Coder nor a token.
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/env.sh"
cd "$REPO_DIR"

pnpm --filter @bernard/cli exec vitest run test/coder/run-mirror.int.test.ts --reporter verbose \
  -t 'a pass copies only what changed > (copies the whole runs folder first|moves forward the modification time|copies the whole runs folder after a failed pass|reports a find that fails)'
