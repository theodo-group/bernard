import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PAST_TRACES } from '@bernard/testing/past-traces'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { jsonlTelemetry } from '#telemetry/jsonl.ts'
import { createRunList } from '#telemetry/runs/run-list.ts'

const KEPT_NO_IDENTITY = ['v0.1.0', 'v0.1.1']

let dir: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'bernard-past-traces-'))
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

function archive(run: string, lines: string[]) {
  mkdirSync(join(dir, run))
  writeFileSync(join(dir, run, 'events.jsonl'), `${lines.join('\n')}\n`)
  if (!KEPT_NO_IDENTITY.includes(run)) {
    const identity = { feature: '118', command: 'run', pid: 1, startedAt: '2026-11-19T10:00:00.000Z' }
    writeFileSync(join(dir, run, 'run.json'), JSON.stringify(identity))
  }
}

const runs = () => createRunList(jsonlTelemetry(dir)).runs()

describe('the run list of a project that ran v0.1.0 to v0.1.4', () => {
  it.each(Object.keys(PAST_TRACES))(
    'lists the run %s wrote, with its pipeline, its status, its steps and its tickets',
    async (version) => {
      archive(version, PAST_TRACES[version] ?? [])

      expect(await runs()).toEqual([
        expect.objectContaining({
          id: version,
          feature: '118',
          slug: 'invoice-export',
          pipelineName: 'default',
          status: 'done',
          steps: [
            expect.objectContaining({ step: 'plan', status: 'passed' }),
            expect.objectContaining({ step: 'tickets', status: 'passed' }),
          ],
          tickets: [expect.objectContaining({ id: '01', title: 'Export the invoices' })],
        }),
      ])
    },
  )

  it('gives each actor its paths, with its view only where the trace wrote one', async () => {
    for (const [version, lines] of Object.entries(PAST_TRACES)) {
      archive(version, lines)
    }

    const listed = await runs()

    expect(listed.map(({ id, actors }) => [id, actors.find((a) => a.actor === 'ticket-01')])).toEqual([
      ['v0.1.4', expect.objectContaining({ paths: ['DONE'], view: { state: 'done' } })],
      ['v0.1.3', expect.objectContaining({ paths: ['DONE'], view: undefined })],
      ['v0.1.2', expect.objectContaining({ paths: ['DONE'], view: undefined })],
      ['v0.1.1', expect.objectContaining({ paths: ['DONE'], view: undefined })],
      ['v0.1.0', expect.objectContaining({ paths: ['DONE'], view: undefined })],
    ])
  })

  it('lists a run whose recorded upstream graph names a step no step id reads, with the steps that ran', async () => {
    const [opening = '', ...rest] = PAST_TRACES['v0.1.4'] ?? []
    const line = JSON.parse(opening)
    const upstream = { start: 'Plan', steps: { Plan: { onPass: 'tickets' }, tickets: { onPass: 'DELIVER' } } }
    archive('v0.1.4', [JSON.stringify({ ...line, pipeline: { ...line.pipeline, upstream } }), ...rest])

    expect((await runs()).map(({ steps }) => steps.map(({ step }) => step))).toEqual([['tickets', 'plan']])
  })
})

describe('who started a run, in the run list', () => {
  const identity = { feature: '118', command: 'run', pid: 1, startedAt: '2026-11-19T10:00:00.000Z' }
  const kept = (run: string, fields: object) => {
    mkdirSync(join(dir, run))
    writeFileSync(join(dir, run, 'events.jsonl'), `${(PAST_TRACES['v0.1.4'] ?? []).join('\n')}\n`)
    writeFileSync(join(dir, run, 'run.json'), JSON.stringify({ ...identity, ...fields }))
  }

  it('is the name the run kept', async () => {
    kept('named', { startedBy: 'Alice' })

    expect(await runs()).toEqual([expect.objectContaining({ id: 'named', startedBy: 'Alice' })])
  })

  it('is unknown for a past run that kept no name, which is still listed', async () => {
    kept('past', {})

    const [listed, ...others] = await runs()

    expect(others).toEqual([])
    expect(listed).toMatchObject({ id: 'past', feature: '118', status: 'done' })
    expect(listed?.startedBy).toBeUndefined()
  })
})
