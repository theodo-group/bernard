import { definePrompt, factoryConfigSchema, z } from '@bernard/contracts/config'
import { describe, expect, it } from 'vitest'
import { RENDERED_FOLDERS } from '#cli/overlay/targets.ts'
import { configSummary } from './project-config.ts'

const SECRETS = [
  'https://acme.atlassian.net',
  'ai-mod-secret-template',
  'acme/secret-repo',
  'secret/records-branch',
  'Secret In Review',
  'Secret Done',
]

const build = definePrompt(z.strictObject({ depth: z.string() }), ({ depth }) => `Build it, ${depth}.`)
const report = definePrompt(z.strictObject({}), () => 'Report.')

const configOf = () =>
  factoryConfigSchema(RENDERED_FOLDERS).parse({
    harness: 'claude-code',
    project: { name: 'Acme' },
    adapters: {
      forge: { type: 'gitlab', host: 'git.acme.example' },
      runner: { type: 'coder', template: 'ai-mod-secret-template', repo: 'acme/secret-repo' },
      records: { type: 'branch', branch: 'secret/records-branch' },
      tracker: {
        type: 'jira',
        statuses: { inReview: 'Secret In Review', done: 'Secret Done' },
        create: { issueType: 'https://acme.atlassian.net' },
      },
    },
    defaultPipeline: 'main',
    pipelines: {
      main: {
        upstream: {
          start: 'plan',
          steps: {
            plan: { prompt: 'Plan the feature.', model: 'deep', effort: 'high', onPass: 'fetch' },
            fetch: { command: 'curl https://acme.example/spec', onPass: 'tickets' },
            tickets: { prompt: 'Cut the tickets.', onPass: 'DELIVER' },
          },
        },
        scopes: { build: { write: ['src/**', 'test/**'] } },
        delivery: {
          graphs: {
            fast: {
              description: 'A small fix',
              start: 'build',
              maxFailures: 3,
              steps: {
                build: {
                  prompt: build({ depth: 'shallow' }),
                  onPass: 'checks',
                  model: 'fast',
                  effort: 'low',
                  maxFailures: 1,
                },
                checks: { script: 'checks.sh', onPass: 'review' },
                review: { gate: true, onPass: 'report' },
                report: { prompt: report(), onPass: 'DONE' },
              },
            },
            slow: {
              description: 'A big change',
              start: 'build',
              steps: { build: { command: 'make', onPass: 'report' }, report: { prompt: 'Report.', onPass: 'DONE' } },
            },
            wide: {
              description: 'Two checks at once',
              start: 'both',
              steps: {
                lint: { command: 'lint' },
                types: { command: 'tsc' },
                both: { parallel: ['lint', 'types'], onPass: 'report' },
                report: { prompt: 'Report.', onPass: 'DONE' },
              },
            },
          },
        },
      },
      side: {
        upstream: {
          start: 'triage',
          steps: {
            tickets: { prompt: 'Cut the tickets.', onPass: 'DELIVER' },
            triage: { prompt: 'Triage.', onPass: 'review' },
            review: { gate: true, onPass: 'interview', onChanges: 'rework' },
            rework: { prompt: 'Rework.', onPass: 'review' },
            interview: {
              interactive: true,
              prompt: 'Plan the feature.',
              description: 'Plans the feature.',
              onPass: 'tickets',
            },
          },
        },
        delivery: {
          graphs: {
            only: {
              start: 'build',
              steps: { build: { command: 'make', onPass: 'report' }, report: { prompt: 'Report.', onPass: 'DONE' } },
            },
          },
        },
      },
    },
  })

describe('configSummary', () => {
  const summary = configSummary(configOf())

  it('names the pipelines, the default one and the upstream steps of each', () => {
    expect(summary.defaultPipeline).toBe('main')
    expect(summary.pipelines.map(({ name, upstream }) => ({ name, upstream }))).toEqual([
      { name: 'main', upstream: ['plan', 'fetch', 'tickets'] },
      { name: 'side', upstream: ['triage', 'review', 'interview', 'tickets', 'rework'] },
      expect.objectContaining({ name: 'optimise' }),
      expect.objectContaining({ name: 'maintenance' }),
      { name: 'dry-run', upstream: ['report'] },
    ])
  })

  it('gives each graph its description and its diagram', () => {
    const main = summary.pipelines.find(({ name }) => name === 'main')
    expect(main?.graphs).toEqual([
      { name: 'fast', description: 'A small fix', mermaid: expect.stringContaining('build') },
      { name: 'slow', description: 'A big change', mermaid: expect.stringContaining('build') },
      { name: 'wide', description: 'Two checks at once', mermaid: expect.stringContaining('both') },
    ])
    expect(main?.graphs[0]?.mermaid).toContain('checks')
    expect(main?.graphs[1]?.mermaid).not.toContain('checks')
  })

  it('gives a gate of the upstream a human row, and the tickets step a row of its own', () => {
    const rows = summary.steps.filter(({ pipeline }) => pipeline === 'side')
    expect(rows.find(({ step }) => step === 'review')).toMatchObject({ kind: 'gate', stepKind: 'human' })
    expect(rows.find(({ step }) => step === 'tickets')).toMatchObject({ kind: 'agent', prompt: 'free text' })
  })

  it('gives an agent step that sets no model nor effort a row with neither', () => {
    const triage = summary.steps.find(({ pipeline, step }) => pipeline === 'side' && step === 'triage')
    expect(triage).toEqual({
      pipeline: 'side',
      step: 'triage',
      kind: 'agent',
      prompt: 'free text',
      stepKind: 'ai',
      harness: 'claude-code',
    })
    expect(triage).not.toHaveProperty('model')
    expect(triage).not.toHaveProperty('effort')
  })

  it('gives an upstream interactive step the human step kind, as a human leads it', () => {
    const interview = summary.steps.find(({ pipeline, step }) => pipeline === 'side' && step === 'interview')
    expect(interview).toMatchObject({ kind: 'interactive', skill: 'interview', stepKind: 'human' })
  })

  it('leaves out the description of a graph that has none', () => {
    const side = summary.pipelines.find(({ name }) => name === 'side')
    expect(side?.graphs).toEqual([{ name: 'only', mermaid: expect.stringContaining('build') }])
    expect(side?.graphs[0]).not.toHaveProperty('description')
  })

  it("lists an agent step with its prompt's params, or no params, harness, model, effort and scope, and its attempts from its graph", () => {
    expect(summary.steps.filter(({ pipeline, graph }) => pipeline === 'main' && graph === 'fast')).toEqual([
      {
        pipeline: 'main',
        graph: 'fast',
        step: 'build',
        kind: 'agent',
        prompt: '{"depth":"shallow"}',
        stepKind: 'ai',
        harness: 'claude-code',
        model: 'fast',
        effort: 'low',
        maxAttempts: 2,
        scope: ['src/**', 'test/**'],
      },
      {
        pipeline: 'main',
        graph: 'fast',
        step: 'checks',
        kind: 'command',
        stepKind: 'command',
        command: 'checks.sh',
        maxAttempts: 4,
      },
      { pipeline: 'main', graph: 'fast', step: 'review', kind: 'gate', stepKind: 'human' },
      {
        pipeline: 'main',
        graph: 'fast',
        step: 'report',
        kind: 'agent',
        prompt: 'no params',
        stepKind: 'ai',
        harness: 'claude-code',
        maxAttempts: 4,
      },
    ])
  })

  it('lists a command step with its command and no harness, and an upstream agent step with its tier', () => {
    expect(summary.steps.filter(({ pipeline, graph }) => pipeline === 'main' && graph === undefined)).toEqual([
      {
        pipeline: 'main',
        step: 'plan',
        kind: 'agent',
        prompt: 'free text',
        stepKind: 'ai',
        harness: 'claude-code',
        model: 'deep',
        effort: 'high',
      },
      {
        pipeline: 'main',
        step: 'fetch',
        kind: 'command',
        stepKind: 'command',
        command: 'curl https://acme.example/spec',
      },
      {
        pipeline: 'main',
        step: 'tickets',
        kind: 'agent',
        prompt: 'free text',
        stepKind: 'ai',
        harness: 'claude-code',
      },
    ])
  })

  it('gives a step of a graph without maxFailures the default attempts', () => {
    expect(summary.steps).toContainEqual({
      pipeline: 'main',
      graph: 'slow',
      step: 'build',
      kind: 'command',
      stepKind: 'command',
      command: 'make',
      maxAttempts: 3,
      scope: ['src/**', 'test/**'],
    })
  })

  it('lists a parallel step with no command and no attempts', () => {
    expect(summary.steps).toContainEqual({ pipeline: 'main', graph: 'wide', step: 'both', kind: 'parallel' })
  })

  it('leaves out the tracker and the runner a config does not set', () => {
    const bare = configSummary(
      factoryConfigSchema(RENDERED_FOLDERS).parse({
        harness: 'claude-code',
        project: { name: 'Acme' },
        adapters: { forge: { type: 'github' } },
      }),
    )
    expect(Object.keys(bare.adapters).toSorted()).toEqual(['forge', 'records', 'telemetry'])
  })

  it('keeps the type of each adapter and none of their values', () => {
    expect(summary.adapters).toEqual({
      tracker: { type: 'jira' },
      forge: { type: 'gitlab' },
      runner: { type: 'coder' },
      records: { type: 'branch' },
      telemetry: { type: 'jsonl' },
    })
    const text = JSON.stringify(summary)
    for (const secret of [...SECRETS, 'git.acme.example']) {
      expect(text).not.toContain(secret)
    }
  })
})
