import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseRecordLines } from '@bernard/contracts/record/record'
import { describe, expect, it } from 'vitest'
import { cliProject } from '#cli-test/helpers/projects/cli-project.ts'
import { recordFile } from '#cli-test/helpers/records/records-on-remote.ts'
import { traceOf } from '#cli-test/helpers/records/trace.ts'

const config = {
  config: `export default {
  harness: 'claude-code',
  models: { claudeCode: { effort: { deep: 'high' } } },
  project: { name: 'Acme' },
  adapters: { forge: { type: 'github' }, runner: { type: 'local' } },
  defaultPipeline: 'main',
}
`,
  pipelines: `export default { pipelines: {
  main: {
    upstream: { start: 'plan', steps: { plan: { prompt: 'plan', onPass: 'tickets' }, tickets: { prompt: 'tickets', onPass: 'DELIVER' } } },
    downstream: { start: 'report', steps: { report: { prompt: 'report', onPass: 'DONE' } } },
    delivery: {
      graphs: {
        ticket: {
          start: 'build',
          steps: {
            build: { prompt: 'build', onPass: 'verify', effort: 'low' },
            verify: { prompt: 'verify', model: 'deep', onPass: 'lint' },
            lint: { command: 'true', onPass: 'ticket-report' },
            'ticket-report': { segment: 'ticket-report', exits: { reported: 'DONE' } },
          },
        },
      },
    },
  },
} }
`,
}

describe.concurrent('the record and the trace of a run', { timeout: 180_000 }, () => {
  it('holds the usage of a command step and of a session as the trace does, the effort a session ran with, from its step or its tier, and no model or effort for a command, and the trace names the orchestrator’s work around each session', async ({
    onTestFinished,
  }) => {
    const project = cliProject(config, onTestFinished)

    const { status, output } = await project.bernard(['run', 'invoices', '--foreground'])

    expect(status, output).toBe(0)
    const record = parseRecordLines(
      recordFile(project.cwd, 'docs/features/invoices/.pipeline/01/log.jsonl') ?? '',
      'the record of ticket 01',
    )
    const results = record.filter((line) => line.kind === 'result')
    const lint = results.find((line) => line.step === 'lint')
    const build = results.find((line) => line.step === 'build')
    const verify = results.find((line) => line.step === 'verify')
    expect(lint?.usage?.durationMs).toBeGreaterThanOrEqual(0)
    for (const field of ['inputTokens', 'outputTokens', 'costUsd', 'aiCredits']) {
      expect(lint?.usage).not.toHaveProperty(field)
    }
    expect(lint).not.toHaveProperty('model')
    expect(lint).not.toHaveProperty('effort')
    expect(build?.usage?.durationMs).toBeGreaterThanOrEqual(0)
    expect(build?.effort).toBe('low')
    expect(verify?.effort).toBe('high')

    const runs = join(project.cwd, 'tmp/factory/runs')
    expect(existsSync(runs)).toBe(true)
    const ends = readdirSync(runs)
      .flatMap((run) =>
        readFileSync(join(runs, run, 'events.jsonl'), 'utf8')
          .split('\n')
          .filter(Boolean),
      )
      .map((line): { type: string; ticket?: string; step?: string; usage?: unknown } => JSON.parse(line))
      .filter((event) => event.type === 'step.end' && event.ticket === '01')
    for (const line of [build, verify, lint]) {
      expect(ends.find((event) => event.step === line?.step)?.usage).toEqual(line?.usage)
    }

    const trace = traceOf(project.cwd)
    const buildAt = (type: string) =>
      trace.findIndex((event) => event.type === type && 'step' in event && event.step === 'build')
    const endedBetween = (from: number, to: number) =>
      trace
        .slice(from, to)
        .flatMap((event) => (event.type === 'work.end' && event.where === 'invoices-01' ? [event.kind] : []))
    expect(endedBetween(0, buildAt('step.start'))).toContain('prepare')
    expect(endedBetween(buildAt('step.end'), trace.length)[0]).toBe('record')
    const lifecycles = new Map<string, string[]>()
    for (const event of trace) {
      if ('workId' in event) {
        lifecycles.set(event.workId, [...(lifecycles.get(event.workId) ?? []), event.type])
      }
    }
    expect(new Set([...lifecycles.values()].map((types) => types.join(' ')))).toEqual(
      new Set(['work.queued work.start work.end']),
    )
  })
})
