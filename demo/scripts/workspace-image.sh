#!/usr/bin/env bash
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/env.sh"

cd "$REPO_DIR"
echo "==> the image of the runner's dockerfile, pushed beside the reference template's main.tf, as the version its folder hashes to (ADR-0064)"
pnpm exec vitest run --dir packages/cli coder-readiness.int --testNamePattern 'workspace image|template version' --reporter verbose
echo "==> an outdated workspace, updated on the local Coder before its next step only"
pnpm exec vitest run --dir packages/cli coder-outdated-workspace.int --reporter verbose
