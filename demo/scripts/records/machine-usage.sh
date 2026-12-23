#!/usr/bin/env bash
# Shows the machine usage of an attempt: runs a feature in a throwaway project on the local runner, whose build
# command holds 100 MB in each of 3 children, prints the CPU time and peak memory of that attempt with the runner,
# platform and method that measured them, equal in its record line and its trace's `step.end`, then the rows of
# `bernard optimise digest`, per step and per runner, platform and method. On a platform with no meter, the attempt
# records no figure. Needs neither Coder nor a token.
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/../env.sh"

cd "$REPO_DIR"
pnpm build >/dev/null
exec node demo/scripts/records/machine-usage.ts "$@"
