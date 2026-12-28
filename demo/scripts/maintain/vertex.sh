#!/usr/bin/env bash
# Shows Google Vertex AI as the Claude Code sessions' credential, on the local runner: a fake `claude` answers the
# check of each tier's model, in a throwaway project that pins its models. (a) Vertex set with an OAuth token, a saved
# token and an API key too: Vertex wins, each other one is said unused, and the sessions' exports hold the Vertex
# variables and no token; (b) no project: refused; (c) a 404 for the `deep` model: refused, with no prompt; (d) a 429:
# a warning, and the run goes on. Needs neither Coder nor a token.
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/../env.sh"

cd "$REPO_DIR"
exec node demo/scripts/maintain/vertex.ts "$@"
