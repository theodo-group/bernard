#!/usr/bin/env bash
# Starts the local Coder with `bernard coder up`, builds the demo's workspace image and pushes its template.
# Safe to run again.
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/env.sh"

mkdir -p "$GIT_DIR"

echo "==> workspace image $WORKSPACE_IMAGE"
pnpm_version="$(node -p "require('$REPO_DIR/package.json').packageManager.split('@')[1]")"
docker build --quiet --build-arg "PNPM_VERSION=$pnpm_version" -t "$WORKSPACE_IMAGE" -f "$DEMO_DIR/coder/workspace.Dockerfile" "$DEMO_DIR/coder" >/dev/null
docker pull --quiet postgres:17-alpine >/dev/null

node "$REPO_DIR/packages/cli/src/bin.ts" coder up

echo "==> template $CODER_TEMPLATE"
coder templates push "$CODER_TEMPLATE" \
  --directory "$DEMO_DIR/coder/template" \
  --variable "git_dir=$GIT_DIR" \
  --variable "image=$WORKSPACE_IMAGE" \
  --variable "coder_network=bernard" \
  --yes >/dev/null

echo "✓ Coder ready at $CODER_URL, template $CODER_TEMPLATE pushed"
