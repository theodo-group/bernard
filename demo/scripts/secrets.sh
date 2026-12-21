#!/usr/bin/env bash
# Shows how secrets are kept out of a ticket's record (ADR-0042) by running the scenarios of the local runner's
# tests: a line and a handoff that leak a secret variable's value and a GitHub key are committed redacted, and a file
# of the record that holds an AWS key or a secret variable's value, or is named after one, and a slug that holds one,
# are refused, with nothing committed or pushed. Then `bernard run` on a Jira project, whose token no overlay names,
# commits its record with the token redacted. Needs neither Coder nor a token.
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/env.sh"

cd "$REPO_DIR"
pnpm exec vitest run --dir packages/cli runner-secrets.int --testNamePattern 'local runner' --reporter verbose
pnpm exec vitest run --dir packages/cli bin.int --testNamePattern 'Jira token' --reporter verbose
