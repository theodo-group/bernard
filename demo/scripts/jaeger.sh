#!/usr/bin/env bash
# Starts the demo's Jaeger (IDR telemetry-and-viewer), where a run's spans land: the `bernard-jaeger` container, OTLP/HTTP on
# 127.0.0.1:4318 and its UI on 16686. Already running: it is left as it is. `demo/scripts/down.sh` removes it.
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/env.sh"

docker info >/dev/null 2>&1 || { echo "✗ Docker is not running" >&2; exit 1; }

if [ -z "$(docker ps -q --filter "name=^$JAEGER$")" ]; then
  echo "==> starting Jaeger, its UI on http://localhost:$JAEGER_UI_PORT"
  docker rm -f "$JAEGER" >/dev/null 2>&1 || true
  docker run -d --rm --name "$JAEGER" -e COLLECTOR_OTLP_ENABLED=true \
    -p "127.0.0.1:$JAEGER_UI_PORT:16686" -p "127.0.0.1:$JAEGER_OTLP_PORT:4318" \
    jaegertracing/all-in-one:1.62.0 >/dev/null
fi
for _ in $(seq 1 60); do curl -fsS "http://127.0.0.1:$JAEGER_UI_PORT/api/services" >/dev/null 2>&1 && break; sleep 1; done
curl -fsS "http://127.0.0.1:$JAEGER_UI_PORT/api/services" >/dev/null
