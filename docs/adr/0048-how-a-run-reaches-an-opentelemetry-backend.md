# How a run reaches an OpenTelemetry backend

Accepted, amended by ADR-0061 and ADR-0062 · 2026-11-13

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

A write-only decorator over the run's writer, switched by the standard `OTEL_*` variables and not by `.factory/`. The JSONL adapter stays the telemetry port's adapter, and OTLP is a push beside it.

- `withSpans(writer, { builder, shutdown, say })` returns a `RunWriter` that writes each line of the `trace` stream to the wrapped writer first, then feeds a span builder. A builder that throws never stops the write or the run: the failure is said once. The other streams pass through.
- Amended by ADR-0061: the run and feature spans open when the run opens, at the identity's `startedAt`, with `bernard.feature` and `bernard.command`; `run.pipeline` adds the pipeline and the harness.
- The span builder turns the trace into one span tree per run: run, feature, ticket, step, attempt. Spans take the trace line's own `at` as start and end time, so a recorded or late-flushed trace keeps its real durations.
- OTLP carries a span once it ends, so a ticket in flight would be invisible. A span processor also exports each ticket and attempt span the moment it opens, with `bernard.open = true` and no end time, and again when it ends, with the same span ID. If a backend refuses a span with no end, the fallback is a heartbeat child span of the open ticket every 60 s.
- Attributes come from names, ids, outcomes and failure classes, never from a prompt, a handoff, an output or a crash's message, which can quote secrets (ADR-0042): a crash sets `bernard.error = true` only. The trace is local scratch, an OTLP backend is not.
- `RunWriter` gains `close`, which flushes and releases what the adapter holds. The JSONL adapter's resolves at once.
- The exporter is `@opentelemetry/exporter-trace-otlp-http`, which speaks OTLP over HTTP with a JSON body. The SDK is imported dynamically, when the endpoint is set. The packages are dependencies imported, not bundled (ADR-0011).
- A run's `run.pipeline` line carries `harness`, the config's, so the spans carry it. The viewer ignores it.

## Consequences

- A project with no OTel endpoint is unchanged: the writer is the JSONL one, nothing is imported.
- The dependencies weigh 24 MB unpacked, 10 `@opentelemetry` packages (`npm install` of the five, measured on 2026-11-13), against the viewer's 2 MB (ADR-0035): the install roughly doubles. The package that dominates is `@opentelemetry/semantic-conventions`, 9.6 MB. Moving the SDK out of the dependencies, to be installed by a project that wants the export, is the way to bring it back down, at the cost of an explicit install step.
- Only the JSON encoding of OTLP/HTTP is offered: `OTEL_EXPORTER_OTLP_PROTOCOL` is not read. A backend that takes OTLP/HTTP with protobuf only needs a collector in front, or the proto exporter later.
- The OpenTelemetry versions are held to the 2.x SDK line with the 0.3xx exporter and `@opentelemetry/api` 1.x, which the SDK's peer range names. The tracing SDK is the merged `@opentelemetry/sdk-trace`, not `sdk-trace-base` and `sdk-trace-node`, which it deprecates; its `TracerProvider` replaces `NodeTracerProvider`, and its processors take the exporter as an option rather than an argument.
- The trace's `harness` on `run.pipeline` is the one change to the trace format.
- A recorded trace is replayed onto the present: the spans take their times from the lines' own `at`, and a backend looks back over a window, so a trace recorded weeks ago would land outside it. The demo slides the whole trace onto now, which keeps every duration as it was.
- The demo shows it without a backend of your own: `pnpm demo:replay` starts `jaegertracing/all-in-one` and points the run at it unless the caller names an endpoint, `pnpm demo:otel` replays a recorded trace into it and checks Jaeger's API holds the run → feature → ticket → step → attempt tree, and `pnpm demo:down` removes the container. Run against `jaegertracing/all-in-one` 1.62.0 on 2026-11-13, the recorded trace of ticket 01's `straight.jsonl` reaches Jaeger as 18 exported spans under 12 span IDs, the tree being the expected one: Jaeger keeps the open export and the ended one of a span as two entries with the same span ID, so whoever reads its API takes the ended one, as the demo's check does; the UI shows the merged span. A backend that refuses a span with no end time leaves the heartbeat child span of the open ticket as the fallback, unused so far.
- How a project follows its runs in its own backend is [docs/observability.md](../observability.md).
- Tokens and cost on the attempt spans, and span links and waiting spans, come later.
