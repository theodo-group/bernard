// Replays a recorded trace through the OTLP decorator (IDR telemetry-and-viewer) and checks Jaeger's API for the span tree it should
// hold: run → feature → ticket → step → attempt. Takes the OTLP endpoint, the Jaeger UI's base URL and the trace's file.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

const [endpoint, jaeger, fixture] = process.argv.slice(2)
const telemetry = join(import.meta.dirname, '..', '..', '..', 'packages', 'telemetry', 'src')
const { otlpTracer, withSpans } = await import(join(telemetry, 'otlp.ts'))
const { spanBuilder } = await import(join(telemetry, 'spans.ts'))

const EXPECTED = {
  'run 7': {
    'feature 7': {
      'step plan': { 'attempt 1': {} },
      'ticket 01': { 'step implement': { 'attempt 1': {} }, 'step validate': { 'attempt 1': {} } },
      'ticket 02': { 'step implement': { 'attempt 1': {} } },
    },
  },
}

const run = `otel-demo-${Date.now()}`
const service = process.env.OTEL_SERVICE_NAME || 'bernard'
const { tracer, shutdown } = await otlpTracer(`${endpoint}/v1/traces`, process.env, '0.0.0-demo')
const builder = spanBuilder(tracer, run)
const sink = {
  run,
  location: 'the demo of the OTel export',
  append: () => {},
  machines: () => {},
  snapshot: () => {},
  close: () => shutdown(),
}
const writer = withSpans(sink, builder, shutdown, (message) => console.error(`✗ ${message}`))

// The spans take their times from the lines' own `at`, so a trace recorded weeks ago would land outside the window a
// backend looks back over. The replay slides the whole trace onto now, which keeps every duration as it was.
const recorded = readFileSync(fixture, 'utf8').trim().split('\n')
const started = Date.parse(JSON.parse(recorded[0]).at)
const offset = Date.now() - started
const lines = recorded.map((line) => {
  const event = JSON.parse(line)
  return JSON.stringify({ ...event, at: new Date(Date.parse(event.at) + offset).toISOString() })
})
for (const line of lines) {
  writer.append({ kind: 'trace' }, line)
}
await writer.close()
console.log(`==> replayed ${lines.length} lines of ${fixture} as the run ${run}`)

const traceOfTheRun = async () => {
  const response = await fetch(`${jaeger}/api/traces?service=${service}&lookback=1h&limit=50`).catch(() => undefined)
  if (response === undefined || !response.ok) {
    return undefined
  }
  const { data } = await response.json()
  return data.find((trace) =>
    trace.spans.some((span) => span.tags.some((tag) => tag.key === 'bernard.run' && tag.value === run)),
  )
}

let trace
for (let attempt = 0; attempt < 30 && trace === undefined; attempt += 1) {
  await sleep(1000)
  trace = await traceOfTheRun()
}
if (trace === undefined) {
  console.error(`✗ Jaeger holds no trace of the run ${run}`)
  process.exit(1)
}

// A ticket's and an attempt's span is exported once when it opens and once when it ends: the ended one is the span.
const spans = new Map()
for (const span of trace.spans) {
  const kept = spans.get(span.spanID)
  if (kept === undefined || span.duration > kept.duration) {
    spans.set(span.spanID, span)
  }
}
const childrenOf = (parent) =>
  Object.fromEntries(
    [...spans.values()]
      .filter((span) => (span.references.find((ref) => ref.refType === 'CHILD_OF')?.spanID ?? '') === parent)
      .sort((a, b) => a.startTime - b.startTime)
      .map((span) => [span.operationName, childrenOf(span.spanID)]),
  )

const tree = childrenOf('')
const show = (node, indent = '    ') =>
  Object.entries(node)
    .map(([name, children]) => `${indent}${name}\n${show(children, `${indent}  `)}`)
    .join('')
console.log(`==> the ${spans.size} spans Jaeger holds, from ${jaeger}/trace/${trace.traceID}`)
process.stdout.write(show(tree))

if (JSON.stringify(tree) !== JSON.stringify(EXPECTED)) {
  console.error(`✗ the tree is not the expected one:\n${show(EXPECTED)}`)
  process.exit(1)
}
console.log(`==> the run → feature → ticket → step → attempt tree is the expected one, ${spans.size} spans`)
