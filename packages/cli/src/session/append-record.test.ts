import { ActorRef } from '@bernard/contracts/actor-ref'
import { PipelineSchema } from '@bernard/contracts/pipeline/pipeline'
import type { RecordLine, RecordOwner } from '@bernard/orchestrator/record/layout'
import { id } from '@bernard/testing/ids'
import { describe, expect, it } from 'vitest'
import { appendThroughRecords } from './append-record.ts'

const FEATURE: RecordOwner = { feature: id.FEATURE }
const TICKET: RecordOwner = { feature: id.FEATURE, ticket: id.FIRST_TICKET }
const step = id.defaultStep('implement')
const passed = { result: 'passed' as const, decisions: [] }

function wired({ packing = async () => 'dGFy', publishing = async () => {} } = {}) {
  const calls: string[] = []
  const warnings: string[] = []
  const append = appendThroughRecords({
    runner: {
      readyWorkingCopy: async (owner) => {
        calls.push(`ready ${owner.feature} from ${owner.baseBranch}`)
      },
      packFiles: async (owner, dir) => {
        calls.push(`pack ${ActorRef.of(owner).name} ${dir}`)
        return packing()
      },
      publishDocuments: async (feature) => {
        calls.push(`publish ${feature}`)
        await publishing()
      },
    },
    records: {
      append: async (owner, { line, files }) => {
        calls.push(`append ${ActorRef.of(owner).name} ${line.kind} ${files ?? 'no files'}`)
      },
    },
    features: 'docs/features',
    warn: (line) => warnings.push(line),
  })
  return { append, calls, warnings }
}

describe('the lines written through the records', () => {
  it.each<[string, RecordLine]>([
    ['result', { kind: 'result', step, attempt: 2, outcome: passed }],
    ['scope', { kind: 'scope', step, attempt: 2, outcome: passed }],
    ['crash', { kind: 'crash', step, attempt: 2, error: 'stopped' }],
  ])('carry the files of the attempt the %s line closes', async (kind, line) => {
    const { append, calls } = wired()

    await append(TICKET, line)

    expect(calls).toEqual(['pack 01 docs/features/invoices/.pipeline/01/implement-2', `append 01 ${kind} dGFy`])
  })

  it('carry no files when the line closes no attempt', async () => {
    const { append, calls } = wired()

    await append(TICKET, { kind: 'event', event: { type: 'retry' } })

    expect(calls).toEqual(['append 01 event no files'])
  })

  it('open the working copy of the feature on its base branch before the start line is written', async () => {
    const { append, calls } = wired()

    await append(FEATURE, { kind: 'start', name: 'default', pipeline: PipelineSchema.parse({ baseBranch: 'develop' }) })

    expect(calls[0]).toBe('ready invoices from develop')
    expect(calls).toContain('append feature start no files')
  })

  it('publish the documents of the feature before the line of its passed step is written', async () => {
    const { append, calls } = wired()

    await append(FEATURE, { kind: 'result', step, attempt: 1, outcome: passed })

    expect(calls.indexOf('publish invoices')).toBeLessThan(calls.findIndex((call) => call.startsWith('append')))
  })

  it('write no line for a passed step whose documents are not published', async () => {
    const { append, calls } = wired({
      publishing: async () => {
        throw new Error('the push was refused')
      },
    })

    await expect(append(FEATURE, { kind: 'result', step, attempt: 1, outcome: passed })).rejects.toThrow('refused')

    expect(calls.some((call) => call.startsWith('append'))).toBe(false)
  })

  it('publish nothing for a ticket, whatever its line', async () => {
    const { append, calls } = wired()

    await append(TICKET, { kind: 'result', step, attempt: 1, outcome: passed })

    expect(calls.some((call) => call.startsWith('publish'))).toBe(false)
  })

  it('write the line without files, and warn, when the attempt cannot be packed', async () => {
    const { append, calls, warnings } = wired({
      packing: async () => {
        throw new Error('the workspace is gone')
      },
    })

    await append(TICKET, { kind: 'crash', step, attempt: 1, error: 'stopped' })

    expect(calls.at(-1)).toBe('append 01 crash no files')
    expect(warnings).toEqual([expect.stringContaining('the workspace is gone')])
  })
})
