#!/usr/bin/env bash
# Shows a gate answered while the run goes on: runs a throwaway project with the local runner, two tickets,
# each with a gate, ticket 02's command step long. Once ticket 01 waits at its gate, `bernard resume -t 01 --approve`
# writes the answer to the feature's inbox, which it prints, and the running process prints
# `ticket 01: gate.approved sent from the command line` while 02's step still runs. 02 is then let through and
# answered the same way, and the run's end is printed. Needs neither Coder nor a token.
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/../env.sh"

cd "$REPO_DIR"
pnpm build >/dev/null
exec node demo/scripts/humans/inbox.ts "$@"
