#!/usr/bin/env bash
# Deletes every demo workspace, and stops the local Coder, the local runner's Postgres, the records' MongoDB and the tracker's stub. `--purge` also removes
# Coder's volume and the demo repositories, for a start from scratch.
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/env.sh"
source "$(dirname "${BASH_SOURCE[0]}")/tracker-env.sh"

if curl -fsS "$CODER_URL/healthz" >/dev/null 2>&1; then
  for ws in $(coder list --output json 2>/dev/null | jq -r --arg t "$CODER_TEMPLATE" '.[] | select(.template_name == $t) | .name'); do
    echo "==> deleting workspace $ws"
    coder delete "$ws" --yes >/dev/null
  done
fi

echo "==> stopping Coder"
docker stop bernard-coder >/dev/null 2>&1 || true

if docker rm -f "$LOCAL_PG" >/dev/null 2>&1; then
  echo "==> stopped the local runner's Postgres"
fi

if docker rm -f "$MONGO" >/dev/null 2>&1; then
  echo "==> stopped the records' MongoDB"
fi

if docker rm -f "$JAEGER" >/dev/null 2>&1; then
  echo "==> removed the demo's Jaeger"
fi

for pidfile in "$STATE_DIR"/*-stub.pid; do
  [ -e "$pidfile" ] || continue
  stub="$(basename "$pidfile" -stub.pid)"
  kill_tracker_stub "$stub"
done

if [ "${1:-}" = "--purge" ]; then
  echo "==> removing the Coder container, its volume and $STATE_DIR"
  docker rm bernard-coder >/dev/null 2>&1 || true
  docker volume rm bernard-coder >/dev/null 2>&1 || true
  rm -f "${XDG_CONFIG_HOME:-$HOME/.config}/bernard/local-coder-password"
  rm -rf "$STATE_DIR"
fi
