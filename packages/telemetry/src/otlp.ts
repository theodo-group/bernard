// The OTLP push beside the JSONL adapter (IDR telemetry-and-viewer): a decorator over a run's writer that turns each line of its trace
// into spans, and the exporter they go through.
import { type EnvSpec, readEnv } from '@bernard/contracts/env'
import type { Tracer } from '@opentelemetry/api'
import type { SpanExporter } from '@opentelemetry/sdk-trace'
import { exportOpenSpans } from './span-export.ts'
import type { SpanBuilder } from './spans/spans.ts'
import type { RunWriter } from './telemetry.ts'

export const OTEL_ENV = {
  tracesEndpoint: { name: 'OTEL_EXPORTER_OTLP_TRACES_ENDPOINT', secret: false },
  endpoint: { name: 'OTEL_EXPORTER_OTLP_ENDPOINT', secret: false },
  serviceName: { name: 'OTEL_SERVICE_NAME', secret: false },
} as const satisfies EnvSpec

/**
 * The writer, whose trace lines also feed `builder`. A line is written to the wrapped writer first; a builder that
 * throws never stops the write or the run, and the failure is said once.
 */
export function withSpans(
  writer: RunWriter,
  { builder, shutdown, say }: { builder: SpanBuilder; shutdown: () => Promise<void>; say: (message: string) => void },
): RunWriter {
  let broken = false
  const failed = (what: string, error: unknown) => {
    if (!broken) {
      broken = true
      say(`the run's spans are not exported: ${what}: ${String(error)}`)
    }
  }
  return {
    ...writer,
    append: (stream, line) => {
      writer.append(stream, line)
      if (stream.kind !== 'trace') {
        return
      }
      try {
        builder.feed(line)
      } catch (error) {
        failed('a line was not turned into spans', error)
      }
    },
    close: async () => {
      try {
        await shutdown()
      } catch (error) {
        failed('the last spans were not flushed', error)
      }
      await writer.close()
    },
  }
}

/** The OTLP/HTTP exporter, and the tracer that feeds it. The SDK is loaded here, not before a run has an endpoint. */
export async function otlpTracer(
  url: string,
  {
    env,
    version,
    refused,
  }: { env: Record<string, string | undefined>; version: string; refused: (error: unknown) => void },
): Promise<{ tracer: Tracer; shutdown: () => Promise<void> }> {
  const [
    { OTLPTraceExporter },
    { TracerProvider, BatchSpanProcessor },
    { resourceFromAttributes, detectResources, envDetector },
    { ATTR_SERVICE_NAME, ATTR_SERVICE_VERSION },
  ] = await Promise.all([
    import('@opentelemetry/exporter-trace-otlp-http'),
    import('@opentelemetry/sdk-trace'),
    import('@opentelemetry/resources'),
    import('@opentelemetry/semantic-conventions'),
  ])
  const exporter = reportingRefusals(new OTLPTraceExporter({ url }), refused)
  const provider = new TracerProvider({
    resource: resourceFromAttributes({
      [ATTR_SERVICE_NAME]: readEnv(OTEL_ENV, env).serviceName || 'bernard',
      [ATTR_SERVICE_VERSION]: version,
    }).merge(detectResources({ detectors: [envDetector] })),
    spanProcessors: [exportOpenSpans(exporter, new BatchSpanProcessor({ exporter }))],
  })
  return { tracer: provider.getTracer('bernard', version), shutdown: () => provider.shutdown() }
}

// Warning: the batch processor hands a refused export to OpenTelemetry's error handler, which drops it in silence.
function reportingRefusals(exporter: SpanExporter, refused: (error: unknown) => void): SpanExporter {
  return {
    export: (spans, done) =>
      exporter.export(spans, (result) => {
        if (result.error !== undefined) {
          refused(result.error)
        }
        done(result)
      }),
    forceFlush: async () => exporter.forceFlush?.(),
    shutdown: () => exporter.shutdown(),
  }
}
