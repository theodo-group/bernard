# shellcheck shell=bash
# The scripts that source this file read its variables, and zsh its own expansion:
# shellcheck disable=SC2034,SC2296
# Sourced by every demo script: the local Coder that `bernard coder up` starts in Docker.
# zsh has no BASH_SOURCE: ${(%):-%x} is the sourced file there.
DEMO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]:-${(%):-%x}}")/.." && pwd)"
REPO_DIR="$(cd "$DEMO_DIR/.." && pwd)"
STATE_DIR="$DEMO_DIR/.state"

# Warning: every coder command of the demo must reach the local Coder only, never the CLI's own sign-in.
export CODER_URL="http://localhost:7080"
export CODER_CONFIG_DIR="$STATE_DIR/coder"

CODER_TEMPLATE="factory-demo"
WORKSPACE_IMAGE="bernard-demo-workspace:latest"
GIT_DIR="$STATE_DIR/git"
COPILOT_TOKEN_FILE="${COPILOT_TOKEN_FILE:-$HOME/.config/bernard-poc/copilot-token}"

# The local runner's demo: one Postgres for every worktree, a database each.
# DEMO_PG and DEMO_PG_PORT let a second checkout run its own beside this one.
LOCAL_PG="${DEMO_PG:-bernard-demo-pg}"
LOCAL_PG_PORT="${DEMO_PG_PORT:-54329}"
# Its password, made once and kept out of the repository: the checkout's `.env` and its copies in the worktrees hold it.
LOCAL_PG_PASSWORD_FILE="$STATE_DIR/pg-password"
# The records' MongoDB, started by `replay.sh --records mongodb`: a single-node replica set, which the adapter needs.
# DEMO_MONGO and DEMO_MONGO_PORT let a second checkout run its own beside this one.
MONGO="${DEMO_MONGO:-bernard-demo-mongo}"
MONGO_PORT="${DEMO_MONGO_PORT:-27029}"
MONGO_DATABASE=bernard
# directConnection: the replica set names its member after the container, which the host does not resolve.
MONGO_URI="mongodb://127.0.0.1:$MONGO_PORT/?directConnection=true"
# The API token the local Jira stub checks, made at the first replay with the tracker.
JIRA_TOKEN_FILE="$STATE_DIR/jira-token"
# The token the local GitHub stub checks, made at the first replay with the tracker.
GITHUB_TOKEN_FILE="$STATE_DIR/github-token"
# The token the local Asana stub checks, made at the first replay with the tracker.
ASANA_TOKEN_FILE="$STATE_DIR/asana-token"

# Jaeger, where the demo follows a run's spans (IDR telemetry-and-viewer): started by the replay unless the caller names an endpoint.
JAEGER="bernard-jaeger"
JAEGER_UI_PORT=16686
JAEGER_OTLP_PORT=4318
