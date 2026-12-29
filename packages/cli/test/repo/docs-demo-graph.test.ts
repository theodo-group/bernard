import { fileURLToPath } from 'node:url'
import { resolvePipeline } from '@bernard/contracts/config'
import { HandoffName } from '@bernard/contracts/ids'
import type { Pipeline } from '@bernard/contracts/pipeline/pipeline'
import { answerSchema } from '@bernard/contracts/step/answer'
import { graphsOfRequest } from '@bernard/orchestrator/graph/request-graphs'
import { beforeAll, describe, expect, it } from 'vitest'
import { loadTeamConfig } from '#cli/config.ts'

type Config = Awaited<ReturnType<typeof loadTeamConfig>>

const WRITE = HandoffName.parse('write')
const PROOFREAD = HandoffName.parse('proofread')

const passed = { result: 'passed', decisions: [] }

const writeAnswer = (handoff: Record<string, unknown>) => ({
  outcome: passed,
  handoff: { demos: [], verdicts: [], ...handoff },
})

describe("this repo's docs-demo graph", () => {
  let config: Config
  let feature: Pipeline

  beforeAll(async () => {
    config = await loadTeamConfig(fileURLToPath(new URL('../../../../.factory', import.meta.url)))
    const resolved = resolvePipeline(config, 'feature')
    if ('error' in resolved) {
      throw new Error(resolved.error)
    }
    feature = resolved.pipeline
  })

  it('refuses a write handoff whose demo needs an undeclared environment', () => {
    const answer = writeAnswer({
      demos: [{ command: 'pnpm demo:docs-demo', proves: 'the graph draws two lanes', needs: ['dockr'] }],
    })

    const parsed = answerSchema(WRITE, config.handoffs).safeParse(answer)

    expect(parsed.success).toBe(false)
    expect(parsed.error?.issues[0]?.path).toEqual(['handoff', 'demos', 0, 'needs', 0])
  })

  it('accepts a write handoff whose demo needs docker', () => {
    const answer = writeAnswer({
      demos: [{ command: 'pnpm demo:docs-demo', proves: 'the graph draws two lanes', needs: ['docker'] }],
    })

    expect(answerSchema(WRITE, config.handoffs).safeParse(answer).success).toBe(true)
  })

  it('accepts a write handoff with no demo, for a docs-only ticket', () => {
    expect(answerSchema(WRITE, config.handoffs).safeParse(writeAnswer({})).success).toBe(true)
  })

  it('refuses a contested answer with no proof', () => {
    const answer = writeAnswer({
      verdicts: [{ from: 'docs/features/x/.pipeline/01/proofread-1', finding: 0, verdict: 'contested' }],
    })

    const parsed = answerSchema(WRITE, config.handoffs).safeParse(answer)

    expect(parsed.success).toBe(false)
    expect(parsed.error?.issues[0]?.path).toEqual(['handoff', 'verdicts', 0, 'proof'])
  })

  it('accepts a contested answer with its proof', () => {
    const answer = writeAnswer({
      verdicts: [
        {
          from: 'docs/features/x/.pipeline/01/proofread-1',
          finding: 0,
          verdict: 'contested',
          proof: 'README.md § Usage',
        },
      ],
    })

    expect(answerSchema(WRITE, config.handoffs).safeParse(answer).success).toBe(true)
  })

  it('refuses a proofread finding of an unknown severity', () => {
    const finding = { file: 'README.md', severity: 'nit', summary: 'A typo.', evidence: 'teh graph' }

    const parsed = answerSchema(PROOFREAD, config.handoffs).safeParse({
      outcome: passed,
      handoff: { findings: [finding] },
    })

    expect(parsed.success).toBe(false)
    expect(parsed.error?.issues[0]?.path).toEqual(['handoff', 'findings', 0, 'severity'])
  })

  it('accepts a proofread finding of a known severity', () => {
    const finding = { file: 'README.md', severity: 'minor', summary: 'A typo.', evidence: 'teh graph' }

    const parsed = answerSchema(PROOFREAD, config.handoffs).safeParse({
      outcome: passed,
      handoff: { findings: [finding] },
    })

    expect(parsed.success).toBe(true)
  })

  it('merges the ticket once the review step has spent its failures', () => {
    expect(feature.delivery.graphs?.['docs-demo']?.steps.review).toMatchObject({ onExhausted: 'merge', maxFailures: 4 })
  })

  it('runs the verify and proofread lanes in parallel, and sends a failure back to write', () => {
    expect(feature.delivery.graphs?.['docs-demo']?.steps.review).toMatchObject({
      parallel: ['verify', 'proofread'],
      onFail: 'write',
    })
  })

  it('describes the ticket graph as a change to source or tests that the viewer does not show', () => {
    expect(graphsOfRequest(feature).find(({ name }) => name === 'ticket')?.description).toBe(
      'A change to source or tests that does not change what the viewer shows, with the docs and demo that go with it.',
    )
  })

  it('offers the tickets step the docs-demo graph after the other graphs', () => {
    const docsDemo = graphsOfRequest(feature).find(({ name }) => name === 'docs-demo')

    expect(graphsOfRequest(feature).map(({ name }) => name)).toEqual([
      'ticket',
      'config-evolution',
      'viewer',
      'docs-demo',
    ])
    expect(docsDemo?.description).toContain('with no other source and no test')
    expect(docsDemo?.ending).toBe('merge')
  })

  it('limits the write step of the docs-demo graph to docs and demo scripts', () => {
    const docsDemo = graphsOfRequest(feature).find(({ name }) => name === 'docs-demo')

    expect(docsDemo?.steps).toEqual([
      {
        id: 'write',
        scope: [
          'docs/assets/**',
          'docs/features/**',
          'docs/glossary/**',
          'docs/idr/**',
          'docs/overlay/**',
          'docs/recipes/**',
          'docs/*.md',
          'demo/README.md',
          'demo/scripts/**',
          'README.md',
          'CONTEXT.md',
          'CONTRIBUTING.md',
          'CLAUDE.md',
          'packages/*/README.md',
          'packages/docs/**',
        ],
      },
      { id: 'review' },
      { id: 'verify', scope: ['tmp/**', 'packages/docs/.vitepress/.temp/**'] },
      { id: 'proofread' },
      { id: 'merge--prepare' },
      { id: 'merge--land' },
      { id: 'merge--ci-fix' },
    ])
  })
})
