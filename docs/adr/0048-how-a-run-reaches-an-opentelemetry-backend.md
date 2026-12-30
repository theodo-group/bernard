# How a run reaches an OpenTelemetry backend

Accepted · 2026-11-13

## Context

ADR-0031 made the JSONL adapter the telemetry port's adapter: `bernard run` writes a run's trace through it, and `bernard view` reads it back. A team that already follows its services in Jaeger, Grafana Tempo, Datadog or Honeycomb cannot follow a run there, nor alert on a ticket stuck for hours. OpenTelemetry's OTLP/HTTP is what those backends take, and they are configured with the standard `OTEL_*` environment variables.

## Criteria

1. **The viewer keeps working**: `bernard view` reads the runs through the port, from the JSONL files.
2. **No config field**: a project with no OpenTelemetry backend sees no change, and `.factory/` grows no option for one.
3. **A run behaves as today without a backend**: nothing is loaded, no connection opens, no handler is installed.
4. **The backend's own variables work as documented**: headers, service name and resource attributes are the SDK's.
5. **Install weight**: the SDK is paid by every project that installs the package (ADR-0035).

## Options

- **An `adapters.telemetry` of type `otlp`.** It replaces the JSONL adapter, so `bernard view` has nothing to read (1), and adds a config field (2). It meets 3 and 4.
- **A second `Telemetry` adapter, chained in the config.** The viewer reads the first and the run writes to both (1). It adds a list-valued config field to a port that has one adapter today (2), and a project must opt in with config rather than with the backend's own variables (4).
- **A write-only decorator over the run's writer, switched by `OTEL_EXPORTER_OTLP_ENDPOINT`.** The JSONL adapter stays the port's adapter and the viewer is untouched (1). No field (2). With the variable unset the writer is the JSONL one itself and the SDK is imported only when it is set (3). The SDK reads the other `OTEL_*` variables (4). It pays the install weight (5).
- **Hand-written OTLP over `fetch`, with no SDK.** It saves the install weight (5), but the team owns the protocol, batching, retries and the variables a backend's documentation names (4).

## Comparison

| Option | 1. Viewer | 2. No config field | 3. Same without a backend | 4. Backend's variables | 5. Install weight |
| --- | --- | --- | --- | --- | --- |
| `otlp` adapter | 🔴 | 🔴 | 🟢 | 🟢 | 🟠 |
| Chained adapters | 🟢 | 🔴 | 🟢 | 🟠 | 🟠 |
| Decorator, env-driven | 🟢 | 🟢 | 🟢 | 🟢 | 🟠 |
| Hand-written OTLP | 🟢 | 🟢 | 🟢 | 🔴 | 🟢 |

🟢 meets · 🟠 partly, or at a cost · 🔴 fails · ⚪ not discussed

## Decision

A write-only decorator over the run's writer, switched by the standard `OTEL_*` variables and not by `.factory/`. The telemetry port's adapter keeps the run, and OTLP is a push beside it.

- The adapter gets each line of the trace first. The export never stops the write or the run.
- A run is one span tree, down to each attempt. Spans take the times of the trace's lines.
- A ticket and an attempt are exported as they open, and again as they end, so that a ticket in flight shows.
- Attributes come from names, ids, outcomes and failure classes, never from a prompt, a handoff, an output or a crash's message, which can quote secrets (ADR-0042): a backend, unlike the trace, is not local scratch.
- The SDK is OpenTelemetry's, over OTLP/HTTP with a JSON body, and is loaded only when an endpoint is set.

## Consequences

- A project with no OTel endpoint is unchanged.
- Every project that installs the package pays the SDK's install weight (ADR-0035). Leaving it to the projects that want the export is the way back, at the cost of an explicit install step.
- A backend that takes OTLP/HTTP with protobuf only needs a collector in front.
- A recorded trace keeps its own times: replaying it into a backend that looks back over a window means moving it to the present.
- How a project follows its runs in its own backend is [docs/observability.md](../observability.md).
- Tokens and cost on the attempt spans, and span links and waiting spans, come later.
