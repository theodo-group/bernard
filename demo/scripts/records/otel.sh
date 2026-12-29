#!/usr/bin/env bash
# Shows a run's telemetry as OpenTelemetry spans (IDR telemetry-and-viewer): starts Jaeger, replays a recorded trace through the OTLP
# decorator, then checks Jaeger's API holds the run → feature → ticket → step → attempt tree it should, and prints the
# trace's URL in the Jaeger UI. Needs neither Coder nor a token.
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/../env.sh"

"$DEMO_DIR/scripts/jaeger.sh"
echo "==> exporting the recorded trace to http://127.0.0.1:$JAEGER_OTLP_PORT, as bernard run does with OTEL_EXPORTER_OTLP_ENDPOINT set"
node "$DEMO_DIR/scripts/records/otel.mjs" "http://127.0.0.1:$JAEGER_OTLP_PORT" "http://127.0.0.1:$JAEGER_UI_PORT" \
  "$REPO_DIR/packages/telemetry/test/fixtures/straight.jsonl"
echo "==> the runs Jaeger holds: http://localhost:$JAEGER_UI_PORT/search?service=${OTEL_SERVICE_NAME:-bernard}"
