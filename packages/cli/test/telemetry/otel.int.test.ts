import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { heard } from '@bernard/testing/waits'
import { describe, expect, it, type TestContext } from 'vitest'
import { attribute, ended, endpoint, leftOpen, names } from '#cli-test/helpers/fakes/otel-backend.ts'
import { gone, killLeft } from '#cli-test/helpers/machine/processes.ts'
import { type CliProject, cliProject } from '#cli-test/helpers/projects/cli-project.ts'
import { anyOf, outputOf } from '#cli-test/helpers/runs/changes.ts'

const config = (graph: string) => ({
  config: `export default {
  harness: 'claude-code',
  project: { name: 'Acme' },
  adapters: { forge: { type: 'github' }, runner: { type: 'local' } },
  defaultPipeline: 'main',
}
`,
  pipelines: `export default { pipelines: {
  main: {
    upstream: { start: 'plan', steps: { plan: { prompt: 'plan', onPass: 'tickets' }, tickets: { prompt: 'tickets', onPass: 'DELIVER' } } },
    downstream: { start: 'report', steps: { report: { prompt: 'report', onPass: 'DONE' } } }, delivery: { graphs: { ticket: ${graph} } },
  },
} }
`,
})

const STRAIGHT = `{ start: 'build', steps: { build: { prompt: 'build', onPass: 'ticket-report' }, 'ticket-report': { segment: 'ticket-report', exits: { reported: 'DONE' } } } }`

const invoices = ({ onTestFinished }: Pick<TestContext, 'onTestFinished'>) =>
  cliProject(config(STRAIGHT), onTestFinished)

// A session that writes a token-shaped string in the feature's folder, which the runner refuses to commit.
const leak = (project: CliProject, step: string) =>
  project.claude.write(step, { path: 'docs/features/invoices/leak.md', content: `ghp_${'a1B2'.repeat(6)}\n` })

const parsed = (line: string): Record<string, unknown> => JSON.parse(line)

/** Every line of the trace of every run the project recorded. */
function traceOf({ cwd }: CliProject): Record<string, unknown>[] {
  const runsDir = join(cwd, 'tmp/factory/runs')
  return (existsSync(runsDir) ? readdirSync(runsDir) : []).flatMap((run) =>
    readFileSync(join(runsDir, run, 'events.jsonl'), 'utf8')
      .split('\n')
      .filter(Boolean)
      .map(parsed),
  )
}

describe.concurrent('bernard run with an OTLP endpoint', () => {
  it('exports the whole trace of a run that reaches done, leaving no span open', async ({ onTestFinished }) => {
    const backend = await endpoint(onTestFinished)
    const project = invoices({ onTestFinished })

    const { status, output } = await project.bernard(['run', 'invoices', '--foreground'], {
      OTEL_EXPORTER_OTLP_ENDPOINT: `${backend.url}/`,
    })

    expect(status, output).toBe(0)
    expect(backend.requests.length).toBeGreaterThan(0)
    expect(backend.requests.every((r) => r.method === 'POST' && r.url === '/v1/traces')).toBe(true)
    const spanNames = [...names(backend.spans)]
    expect(new Set(spanNames.filter((name) => !name.startsWith('work ')))).toEqual(
      new Set([
        'run invoices',
        'feature invoices',
        'ticket 01',
        'step plan',
        'step tickets',
        'step build',
        'step ticket-report--report',
        'step report',
        'attempt 1',
      ]),
    )
    expect(spanNames).toEqual(expect.arrayContaining(['work prepare', 'work record', 'work release']))
    expect(leftOpen(backend.spans)).toEqual([])
    // A ticket and an attempt are exported twice: open, with no end time, then ended.
    expect(
      backend.spans.filter((span) => attribute(span, 'bernard.open')?.boolValue === true).map((s) => s.name),
    ).toEqual(expect.arrayContaining(['ticket 01', 'attempt 1']))
    const span = (name: string) => {
      const found = ended(backend.spans).find((candidate) => candidate.name === name)
      if (found === undefined) {
        throw new Error(`no ended span named ${name}`)
      }
      return found
    }
    const root = span('run invoices')
    expect(root.parentSpanId ?? '').toBe('')
    expect(span('feature invoices').parentSpanId).toBe(root.spanId)
    expect(span('ticket 01').parentSpanId).toBe(span('feature invoices').spanId)
    expect(span('step build').parentSpanId).toBe(span('ticket 01').spanId)
    expect(
      ended(backend.spans).find((s) => s.name === 'attempt 1' && attribute(s, 'bernard.step')?.stringValue === 'build')
        ?.parentSpanId,
    ).toBe(span('step build').spanId)
    expect(attribute(root, 'bernard.status')?.stringValue).toBe('done')
    expect(attribute(root, 'bernard.harness')?.stringValue).toBe('claude-code')
  })

  it('exports the trace of a run a fatal runner error stops, from the traces endpoint alone', async ({
    onTestFinished,
  }) => {
    const backend = await endpoint(onTestFinished)
    const project = invoices({ onTestFinished })
    leak(project, 'plan')

    const { status, output } = await project.bernard(['run', 'invoices', '--foreground'], {
      OTEL_EXPORTER_OTLP_TRACES_ENDPOINT: `${backend.url}/v1/traces`,
    })

    expect(status, output).toBe(1)
    expect(backend.requests.every((r) => r.url === '/v1/traces')).toBe(true)
    expect(names(backend.spans)).toContain('run invoices')
    expect(leftOpen(backend.spans)).toEqual([])
    const root = ended(backend.spans).find((span) => span.name === 'run invoices')
    expect(attribute(root, 'bernard.status')?.stringValue).toBe('stalled')
  })

  it('ends the open spans as interrupted on SIGTERM, and exits 143', async ({ onTestFinished }) => {
    const backend = await endpoint(onTestFinished)
    const project = invoices({ onTestFinished })
    project.claude.hang('build', '01')
    const run = project.start(['run', 'invoices', '--foreground'], { OTEL_EXPORTER_OTLP_ENDPOINT: backend.url })

    const building = () => backend.spans.filter((span) => attribute(span, 'bernard.step')?.stringValue === 'build')
    await heard(
      () => {
        if (run.child.exitCode !== null || run.child.signalCode !== null) {
          throw new Error(`the run ended before its build:\n${run.output()}`)
        }
        return building().some((span) => span.name === 'attempt 1')
      },
      {
        what: () => `the open span of the attempt of build:\n${run.output()}`,
        subscribe: anyOf(backend.subscribe, outputOf(run.child)),
      },
    )
    run.child.kill('SIGTERM')

    expect(await run.closed).toEqual({ code: 143, signal: null })
    expect(leftOpen(backend.spans)).toEqual([])
    const attempt = ended(building()).find((span) => span.name === 'attempt 1')
    expect(attempt?.status).toMatchObject({ code: 2, message: 'interrupted' })
    const root = ended(backend.spans).find((span) => span.name === 'run invoices')
    expect(attribute(root, 'bernard.status')?.stringValue).toBe('interrupted')
  })

  it('exits as it would with no endpoint when the backend refuses the connection, within the flush ceiling', async ({
    onTestFinished,
  }) => {
    const backend = await endpoint(onTestFinished)
    backend.close()
    const plain = invoices({ onTestFinished })
    const exported = invoices({ onTestFinished })

    // Both runs race under the same load, so the comparison stands on a loaded runner.
    const timed = async (project: CliProject, env?: Record<string, string>) => {
      const started = Date.now()
      const result = await project.bernard(['run', 'invoices', '--foreground'], env)
      return { ...result, took: Date.now() - started }
    }
    const [quiet, refused] = await Promise.all([
      timed(plain),
      timed(exported, { OTEL_EXPORTER_OTLP_ENDPOINT: backend.url }),
    ])

    expect(refused.status, refused.output).toBe(quiet.status)
    expect(refused.status, refused.output).toBe(0)
    expect(backend.requests).toEqual([])
    // The run waits for the flush no longer than its ceiling, on top of what it takes without any export.
    expect(refused.took).toBeLessThan(quiet.took + 30_000)
  })

  it('exits 143 on SIGTERM with no endpoint too, once it stopped its attached steps', async (context) => {
    const project = invoices(context)
    project.claude.hang('build', '01')
    const run = project.start(['run', 'invoices', '--foreground'])

    const building = () => project.claude.pids('build', '01')
    context.onTestFinished(() => building().forEach(killLeft))
    await run.reached(() => building().length === 1, { what: 'the session of build 01', signals: project.signals })
    run.child.kill('SIGTERM')

    expect(await run.closed).toEqual({ code: 143, signal: null })
    await Promise.all(building().map(gone))
  })

  it('names the harness on the pipeline line of a run and of a resumed run', async (context) => {
    const project = invoices(context)
    const first = await project.bernard(['run', 'invoices', '--foreground'])
    const second = await project.bernard(['resume', 'invoices', '--foreground'])

    const pipelines = traceOf(project).filter((line) => line.type === 'run.pipeline')
    expect(pipelines, `${first.output}${second.output}`).toMatchObject([
      { harness: 'claude-code' },
      { harness: 'claude-code' },
    ])
  })
})
