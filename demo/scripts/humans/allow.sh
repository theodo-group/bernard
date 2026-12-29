#!/usr/bin/env bash
# Shows how a human allows a step to write outside its write scope, by running the scenarios of `bernard resume --allow`'s
# integration test: a step writes a workflow file outside its scope and fails, `bernard status` prints the `--allow`
# command with the restored file, `bernard resume --allow` records the allowance, puts the file back from the patch kept in
# the step's record folder and runs the step again; a step that returned blocked is allowed with a glob the human types,
# a file changed since the restore is refused naming it with nothing recorded, and a patch that holds a secret is kept out of the record.
# A step that restores `-x.md` and returns an error holding a line break and an escape has it printed on one line, the escape
# spelled out, and `bernard status` suggests `--allow=-x.md`, which `bernard resume` takes.
# Each scenario prints the `bernard status` and `bernard resume` it runs, with their output. Needs neither Coder nor a token.
# With --viewer, builds the package, stalls the first scenario's run in a throwaway project and serves the viewer on it,
# on http://localhost:4321 unless --port names another, until Ctrl-C removes the project.
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/../env.sh"

cd "$REPO_DIR"
if [ "${1:-}" = --viewer ]; then
  shift
  pnpm build >/dev/null
  exec node demo/scripts/humans/allow-viewer.ts "$@"
fi
BERNARD_DEMO=1 pnpm exec vitest run --dir packages/cli allow.int --reporter verbose
