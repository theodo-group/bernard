import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DEFAULT_BRANCH_NAMING } from '@bernard/contracts/branch-naming'
import { DecisionId, FeatureName } from '@bernard/contracts/ids'
import { PipelineSchema } from '@bernard/contracts/pipeline'
import type { WorkingCopy } from '@bernard/orchestrator/ports'
import { aLinearUpstream } from '@bernard/testing/feature'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { type Digest, digest } from '#cli/digest.ts'
import { bernardCli } from './helpers/bernard-cli.ts'
import { branchRecordReads } from './helpers/branch-records.ts'
import {
  AT,
  FIRST,
  type Fixture,
  failed,
  mergedProject,
  parking,
  plain,
  reviewed,
  SECOND,
  scopedCheck,
  unclassified,
} from './helpers/merged-records.ts'
import { recordFile } from './helpers/records-on-remote.ts'
import type { ScratchProject } from './helpers/scratch-project.ts'

type Cause = Digest['causes'][number]

const projects: ScratchProject[] = []

afterAll(() => {
  for (const created of projects) {
    created.remove()
  }
})

function gitFailingThenOutside(): WorkingCopy {
  let throwsLeft = 3
  return {
    checkpoint: async () => 'start',
    holdsCheckpoint: async () => true,
    changedSince: async () => {
      if (throwsLeft > 0) {
        throwsLeft -= 1
        throw new Error('git failed')
      }
      return ['docs/out.md']
    },
    restore: async () => {},
    saveOutside: async () => [],
    applyPatch: async () => {},
  }
}

async function project(features: Record<string, Fixture>): Promise<ScratchProject> {
  const scratch = await mergedProject(features)
  projects.push(scratch)
  return scratch
}

const validating = PipelineSchema.parse({
  upstream: aLinearUpstream('plan'),
  downstream: { start: 'report', steps: { report: { prompt: 'report', onPass: 'DONE' } } },
  delivery: {
    graphs: {
      ticket: {
        start: 'validate',
        steps: { validate: { prompt: 'validate', onPass: 'report' }, report: { prompt: 'report', onPass: 'DONE' } },
      },
    },
  },
})

const selfReviewed = PipelineSchema.parse({
  upstream: aLinearUpstream('plan'),
  downstream: { start: 'report', steps: { report: { prompt: 'report', onPass: 'DONE' } } },
  delivery: {
    graphs: {
      ticket: {
        maxFailures: 30,
        steps: {
          implement: { prompt: 'implement', onPass: 'report', handoff: 'code-review' },
          report: { prompt: 'report', onPass: 'DONE' },
        },
      },
    },
  },
})

const audit = PipelineSchema.parse({
  upstream: {
    start: 'audit',
    steps: { audit: { prompt: 'Do the step.', onPass: 'report' }, report: { prompt: 'Do the step.', onPass: 'DONE' } },
  },
})

const reviewFinding = (overrides: object = {}) => ({
  severity: 'major',
  category: 'tests',
  file: 'src/a.ts',
  line: 3,
  rule: null,
  finding: 'The empty cart is reached by no scenario.',
  fix: 'Add a scenario with an empty cart.',
  reviewer: 'review-tests',
  ...overrides,
})

const SCOPED_FINDINGS = [
  reviewFinding({ severity: 'minor', category: 'naming', reviewer: 'review-quality', finding: 'A vague name.' }),
  reviewFinding({ finding: 'x'.repeat(300), fix: 'y'.repeat(300) }),
  reviewFinding({
    severity: 'blocking',
    category: 'standards',
    rule: 'CLAUDE.md § Comments',
    reviewer: 'review-quality',
    finding: 'A comment restates the code.',
    fix: 'Remove it.',
  }),
  reviewFinding({ severity: 'blocking' }),
  reviewFinding(),
]

describe.concurrent('optimise digest', () => {
  let scratch: ScratchProject
  let digested: Digest
  let names: string[]
  // WARNING: building the records spawns dozens of git processes, too slow for the default timeout when the suite runs in parallel.
  beforeAll(async () => {
    scratch = await project({
      rich: {
        script: {
          pipeline: reviewed,
          changes: 'Split the second use case.',
          steps: {
            '01:implement': [new Error('the session died'), failed('checks-red'), failed('checks-red')],
          },
        },
      },
      plain: { script: { pipeline: plain } },
      audited: { script: { pipeline: audit, name: 'audit' } },
      unstepped: {
        script: { pipeline: reviewed, changes: 'Rename it.' },
        tamper: (text) => text.replace(',"step":"review"}', '}'),
      },
      reported: {
        script: { pipeline: plain },
        unmergedBranches: [
          DEFAULT_BRANCH_NAMING.featureBranch(FeatureName.parse('reported')),
          DEFAULT_BRANCH_NAMING.ticketBranch(FeatureName.parse('reported'), FIRST),
        ],
      },
      recovered: {
        script: {
          pipeline: reviewed,
          changes: 'Again.',
          steps: {
            '01:implement': [failed('checks-red'), { result: 'passed', decisions: [] }, failed('checks-red')],
          },
        },
      },
      retried: {
        script: {
          pipeline: parking,
          retryAfter: 3,
          steps: { '01:implement': [failed('checks-red'), failed('checks-red'), failed('checks-red')] },
        },
      },
      parked: {
        script: {
          pipeline: plain,
          steps: { '01:implement': [{ result: 'blocked', error: 'no access', decisions: [] }] },
        },
      },
      untyped: { script: { pipeline: plain, steps: { '01:implement': [unclassified] } } },
      scoped: {
        script: {
          pipeline: selfReviewed,
          steps: { '01:implement': [failed('review-major-findings', 'Code review kept 4 major findings.')] },
        },
        files: { '.pipeline/01/implement-1/handoff.json': JSON.stringify({ findings: SCOPED_FINDINGS }) },
      },
      minor: {
        script: {
          pipeline: selfReviewed,
          steps: { '01:implement': [failed('review-major-findings', 'Code review kept no major finding.')] },
        },
        files: {
          '.pipeline/01/implement-1/handoff.json': JSON.stringify({ findings: [reviewFinding({ severity: 'minor' })] }),
        },
      },
      validated: {
        script: {
          pipeline: validating,
          steps: { '01:validate': [failed('acceptance-gap', 'Criterion 2 is unproven.')] },
        },
        files: {
          '.pipeline/01/validate-1/handoff.json': JSON.stringify({
            findings: [
              { class: 'acceptance-gap', criterion: '2', finding: 'No test proves the empty cart.', fix: 'Add one.' },
            ],
          }),
        },
      },
      emptied: { script: { pipeline: plain }, files: { 'optimise.json': '' } },
      unmatched: {
        script: {
          pipeline: plain,
          steps: { '01:implement': [failed('only-analysed')] },
          sessions: { '01:implement': [{ usage: { durationMs: 1000 }, model: 'opus' }] },
        },
        files: { 'optimise.json': '{}' },
      },
      damaged: {
        script: { pipeline: plain, steps: { '01:implement': [failed('only-damaged')] } },
        files: { 'optimise.json': JSON.stringify({ analysedAt: '2026-10-01T00:00:00.000Z', causes: [] }).slice(0, -2) },
      },
      optimised: {
        script: { pipeline: plain, steps: { '01:implement': [failed('only-optimised')] } },
        files: { 'optimise.json': JSON.stringify({ analysedAt: '2026-10-01T00:00:00.000Z', causes: [] }) },
      },
      looped: { script: { pipeline: plain, name: 'optimise' } },
      stuck: {
        script: { pipeline: plain, tickets: [FIRST, SECOND], steps: { '02:implement': ['hang'] } },
      },
      waiting: { script: { pipeline: plain, steps: { ':plan': ['hang'] } } },
      live: { script: { pipeline: plain, steps: { '01:implement': ['hang'] } } },
      broken: {
        script: { pipeline: plain },
        tamper: (text) => text.replaceAll('"step":"implement"', '"step":"validate"'),
      },
      garbled: { script: { pipeline: plain }, tamper: (text) => `<<<<<<< HEAD\n${text}` },
    })
    digested = await digest({ cwd: scratch.cwd, createRecordReads: branchRecordReads, env: {} })
    names = digested.features.map(String)
  }, 120_000)

  it('counts the failures by class, the crashes, the exhausted steps and the feedback across features', () => {
    const counted = digested.causes
      .filter(({ features }) => features.includes(FeatureName.parse('rich')))
      .map(({ key, count, features }) => ({ key, count, features }))
    expect(counted).toEqual([
      { key: 'failure:implement:checks-red', count: 7, features: ['recovered', 'retried', 'rich'] },
      { key: 'changes-requested:review', count: 2, features: ['recovered', 'rich'] },
      { key: 'exhausted:implement', count: 2, features: ['retried', 'rich'] },
      { key: 'crash:implement', count: 1, features: ['rich'] },
    ])
  })

  it('counts the changes a human requested under no step when the record does not hold it', () => {
    expect(digested.causes).toContainEqual(
      expect.objectContaining({
        key: 'changes-requested:',
        kind: 'changes-requested',
        step: '',
        count: 1,
        features: [FeatureName.parse('unstepped')],
      }),
    )
  })

  it('does not exhaust a step whose failures a pass separates', () => {
    const exhausted = digested.causes.find(({ kind }) => kind === 'exhausted')
    expect(exhausted?.features).not.toContain('recovered')
  })

  it('exhausts a step the machine parked, though a retry refilled its failures afterwards', () => {
    const exhausted = digested.causes.find(({ kind }) => kind === 'exhausted')
    expect(exhausted?.features).toContain('retried')
  })

  it('counts a failure without a class as unclassified', () => {
    expect(digested.causes).toContainEqual({
      key: 'failure:implement:unclassified',
      kind: 'failure',
      step: 'implement',
      failureClass: 'unclassified',
      count: 1,
      features: [FeatureName.parse('untyped')],
      lastAt: AT,
    })
  })

  it('splits a failed attempt among the review causes of its blocking and major findings, whatever its step', () => {
    const review = digested.causes.flatMap((cause) =>
      cause.kind === 'review'
        ? [
            {
              key: cause.key,
              kind: cause.kind,
              step: cause.step,
              reviewer: cause.reviewer,
              category: cause.category,
              rule: cause.rule,
              count: cause.count,
              attempts: cause.attempts,
              findings: cause.findings,
              features: cause.features,
            },
          ]
        : [],
    )
    expect(review).toEqual([
      {
        key: 'review:implement:review-tests:tests',
        kind: 'review',
        step: 'implement',
        reviewer: 'review-tests',
        category: 'tests',
        rule: undefined,
        count: 0.75,
        attempts: 1,
        findings: 3,
        features: ['scoped'],
      },
      {
        key: 'review:implement:review-quality:standards:CLAUDE.md § Comments',
        kind: 'review',
        step: 'implement',
        reviewer: 'review-quality',
        category: 'standards',
        rule: 'CLAUDE.md § Comments',
        count: 0.25,
        attempts: 1,
        findings: 1,
        features: ['scoped'],
      },
    ])
  })

  it('samples a review cause by one finding of the handoff to read, its index, the finding and its fix cut short', () => {
    const tests = digested.causes.find(({ key }) => key === 'review:implement:review-tests:tests')
    expect(tests?.samples).toEqual([
      {
        feature: FeatureName.parse('scoped'),
        ticket: FIRST,
        attempt: 1,
        record: 'docs/features/scoped/.pipeline/01/implement-1/handoff.json',
        finding: 1,
        excerpt: 'x'.repeat(160),
        fix: 'y'.repeat(80),
      },
    ])
  })

  it('counts by its class a failed attempt whose handoff holds no blocking or major finding, sampled by its handoff', () => {
    const cause = digested.causes.find(({ key }) => key === 'failure:implement:review-major-findings')
    expect(cause).toEqual({
      key: 'failure:implement:review-major-findings',
      kind: 'failure',
      step: 'implement',
      failureClass: 'review-major-findings',
      count: 1,
      features: ['minor'],
      lastAt: AT,
      samples: [
        {
          feature: FeatureName.parse('minor'),
          ticket: FIRST,
          attempt: 1,
          record: 'docs/features/minor/.pipeline/01/implement-1/handoff.json',
          excerpt: 'Code review kept no major finding.',
        },
      ],
    })
  })

  it('counts by its class the failure of a step that does not answer with the code-review handoff, though its handoff holds findings', () => {
    expect(digested.causes).toContainEqual(
      expect.objectContaining({ key: 'failure:validate:acceptance-gap', count: 1, features: ['validated'] }),
    )
    expect(digested.causes.filter(({ step }) => step === 'validate').map(({ kind }) => kind)).not.toContain('review')
  })

  it('gives every cause its key', () => {
    expect(digested.causes.map(({ key }) => key)).toEqual([
      'failure:implement:checks-red',
      'changes-requested:review',
      'exhausted:implement',
      'failure:implement:only-damaged',
      'failure:implement:review-major-findings',
      'crash:implement',
      'failure:implement:only-analysed',
      'changes-requested:',
      'failure:implement:unclassified',
      'failure:validate:acceptance-gap',
      'review:implement:review-tests:tests',
      'review:implement:review-quality:standards:CLAUDE.md § Comments',
    ])
  })

  it('samples a crash by the log line that holds its error', () => {
    const crash = digested.causes.find(({ kind }) => kind === 'crash')
    expect(crash?.samples).toEqual([
      {
        feature: FeatureName.parse('rich'),
        ticket: FIRST,
        attempt: 1,
        record: expect.stringMatching(/^docs\/features\/rich\/\.pipeline\/01\/log\.jsonl:\d+$/),
        excerpt: expect.stringContaining('the session died'),
      },
    ])
    const [path = '', line = ''] = crash?.samples?.[0]?.record.split(':') ?? []
    const held = (recordFile(scratch.cwd, path) ?? '').split('\n')[Number(line) - 1] ?? ''
    expect(JSON.parse(held)).toMatchObject({
      kind: 'crash',
      step: 'implement',
      error: expect.stringContaining('the session died'),
    })
  })

  it('ranks the causes across features, the most repeated first', () => {
    const [first, second, ...others] = digested.causes
    expect(first).toEqual({
      key: 'failure:implement:checks-red',
      kind: 'failure',
      step: 'implement',
      failureClass: 'checks-red',
      count: 7,
      features: ['recovered', 'retried', 'rich'].map((name) => FeatureName.parse(name)),
      lastAt: AT,
    } satisfies Cause)
    expect(second).toEqual({
      key: 'changes-requested:review',
      kind: 'changes-requested',
      step: 'review',
      count: 2,
      features: ['recovered', 'rich'].map((name) => FeatureName.parse(name)),
      lastAt: AT,
      samples: [
        {
          feature: FeatureName.parse('recovered'),
          ticket: FIRST,
          record: expect.stringMatching(/^docs\/features\/recovered\/\.pipeline\/01\/log\.jsonl:\d+$/),
          excerpt: 'Again.',
        },
        {
          feature: FeatureName.parse('rich'),
          ticket: FIRST,
          record: expect.stringMatching(/^docs\/features\/rich\/\.pipeline\/01\/log\.jsonl:\d+$/),
          excerpt: 'Split the second use case.',
        },
      ],
    } satisfies Cause)
    expect(others).toContainEqual({
      key: 'exhausted:implement',
      kind: 'exhausted',
      step: 'implement',
      count: 2,
      features: ['retried', 'rich'].map((name) => FeatureName.parse(name)),
      lastAt: AT,
    })
  })

  it('leaves out a feature whose optimise.json on the base branch matches the schema, and its causes', () => {
    expect(names).not.toContain('optimised')
    expect(digested.causes.map(({ key }) => key)).not.toContain('failure:implement:only-optimised')
  })

  it('analyses a feature whose graph ends on report, its code branches never merged, from the records branch', () => {
    expect(names).toContain('reported')
  })

  it('analyses a feature whose upstream ended it with no ticket, as a run that ended', () => {
    expect(names).toContain('audited')
  })

  it('leaves out a feature whose record is only on a feature branch', () => {
    expect(names).not.toContain('live')
  })

  it('leaves out a merged feature whose tickets are not all done', () => {
    expect(names).not.toContain('stuck')
  })

  it('leaves out a merged feature whose ticket is blocked by a blocked step', () => {
    expect(names).not.toContain('parked')
  })

  it('leaves out a merged feature whose upstream is not done', () => {
    expect(names).not.toContain('waiting')
  })

  it('leaves out a feature of the optimise pipeline', () => {
    expect(names).not.toContain('looped')
  })

  it('lists a feature whose ticket ran steps its pipeline does not declare as skipped, and digests the others', () => {
    expect(names).not.toContain('broken')
    expect(digested.skipped).toContainEqual({
      feature: FeatureName.parse('broken'),
      reason: expect.stringContaining('holds steps its pipeline does not: validate'),
    })
  })

  it('lists a feature whose records cannot be parsed as skipped, and digests the others', () => {
    expect(names).not.toContain('garbled')
    expect(digested.skipped.map(({ feature }) => feature)).toEqual(['broken', 'garbled'])
  })

  it('analyses again a feature whose optimise.json does not match the schema, with its causes and its profile', () => {
    expect(names).toContain('unmatched')
    expect(digested.skipped.map(({ feature }) => feature)).not.toContain('unmatched')
    expect(digested.causes).toContainEqual(
      expect.objectContaining({ key: 'failure:implement:only-analysed', count: 1, features: ['unmatched'] }),
    )
    expect(digested.profiled).toEqual(['unmatched'])
  })

  it('analyses again a feature whose optimise.json in the format of today is damaged, with its causes', () => {
    expect(names).toContain('damaged')
    expect(digested.skipped.map(({ feature }) => feature)).not.toContain('damaged')
    expect(digested.causes).toContainEqual(
      expect.objectContaining({ key: 'failure:implement:only-damaged', count: 1, features: ['damaged'] }),
    )
  })

  it('analyses again a feature whose optimise.json is empty', () => {
    expect(names).toContain('emptied')
  })

  it('lists the features it analysed', () => {
    expect(names).toEqual([
      'audited',
      'damaged',
      'emptied',
      'minor',
      'plain',
      'recovered',
      'reported',
      'retried',
      'rich',
      'scoped',
      'unmatched',
      'unstepped',
      'untyped',
      'validated',
    ])
  })

  it('prints the digest when no handoff directory is given', async () => {
    const { bernard } = bernardCli(scratch.cwd, { PATH: '/usr/local/bin:/usr/bin:/bin' })
    const { status, stdout } = await bernard(['optimise', 'digest'])
    expect(status).toBe(0)
    expect(JSON.parse(stdout)).toEqual(JSON.parse(JSON.stringify(digested)))
  })

  it('refuses `bernard optimise` without digest', async () => {
    const { bernard } = bernardCli(scratch.cwd, { PATH: '/usr/local/bin:/usr/bin:/bin' })
    expect((await bernard(['optimise'])).status).toBe(2)
  })

  it('refuses an operand after `bernard optimise digest`', async () => {
    const { bernard } = bernardCli(scratch.cwd, { PATH: '/usr/local/bin:/usr/bin:/bin' })
    const extra = await bernard(['optimise', 'digest', 'extra'])
    expect(extra.status).toBe(2)
    expect(extra.stderr).toContain('bernard optimise digest takes no operand: extra')
  })

  it('gives no feature when none is left to analyse, and the command exits 0', async () => {
    const empty = await project({ live: { script: { pipeline: plain, steps: { '01:implement': ['hang'] } } } })
    expect(await digest({ cwd: empty.cwd, createRecordReads: branchRecordReads, env: {} })).toEqual({
      features: [],
      skipped: [],
      causes: [],
      followUps: [],
      steps: [],
      profiled: [],
    })
    const { bernard } = bernardCli(empty.cwd, { PATH: '/usr/local/bin:/usr/bin:/bin' })
    expect((await bernard(['optimise', 'digest'])).status).toBe(0)
  }, 60_000)

  it('writes the digest as the handoff of result.json in BERNARD_HANDOFF_DIR', async () => {
    const empty = await project({ live: { script: { pipeline: plain, steps: { '01:implement': ['hang'] } } } })
    const handoff = mkdtempSync(join(tmpdir(), 'bernard-optimise-handoff-'))
    projects.push({ ...empty, remove: () => rmSync(handoff, { recursive: true, force: true }) })
    const { bernard } = bernardCli(empty.cwd, { PATH: '/usr/local/bin:/usr/bin:/bin', BERNARD_HANDOFF_DIR: handoff })
    expect((await bernard(['optimise', 'digest'])).status).toBe(0)
    expect(JSON.parse(readFileSync(join(handoff, 'result.json'), 'utf8'))).toEqual({
      handoff: { features: [], skipped: [], causes: [], followUps: [], steps: [], profiled: [] },
    })
  }, 60_000)

  it('fails, and writes no digest, when the records cannot be fetched from the remote', async () => {
    const unreachable = await project({ plain: { script: { pipeline: plain } } })
    unreachable.git('remote', 'set-url', 'origin', join(unreachable.root, 'missing.git'))
    await expect(digest({ cwd: unreachable.cwd, createRecordReads: branchRecordReads, env: {} })).rejects.toThrow(
      'the records cannot be fetched',
    )
    const { bernard } = bernardCli(unreachable.cwd, { PATH: '/usr/local/bin:/usr/bin:/bin' })
    const { status, stdout } = await bernard(['optimise', 'digest'])
    expect(status).toBe(1)
    expect(stdout).toBe('')
  }, 60_000)
})

describe('optimise digest bounds', () => {
  const flaky = PipelineSchema.parse({
    upstream: aLinearUpstream('plan'),
    downstream: { start: 'report', steps: { report: { prompt: 'report', onPass: 'DONE' } } },
    delivery: {
      graphs: {
        ticket: {
          maxFailures: 30,
          steps: { implement: { prompt: 'implement', onPass: 'report' }, report: { prompt: 'report', onPass: 'DONE' } },
        },
      },
    },
  })
  const flakyRuns = { script: { pipeline: flaky, steps: { '01:implement': [failed('flaky')] } } }

  it('keeps 20 causes of 23, every feature of a cause, and an excerpt of 160 characters of 600 of error or feedback', async () => {
    const classes = Array.from({ length: 21 }, (_, index) => failed(`class-${index}`, 'x'.repeat(600)))
    const { cwd } = await project({
      many: { script: { pipeline: flaky, steps: { '01:implement': classes } } },
      ...Object.fromEntries(Array.from({ length: 6 }, (_, index) => [`flaky-${index}`, flakyRuns])),
      long: {
        script: { pipeline: reviewed, changes: 'x'.repeat(600) },
      },
    })
    const { causes } = await digest({ cwd, createRecordReads: branchRecordReads, env: {} })
    expect(causes).toHaveLength(20)
    expect(causes[0]).toMatchObject({ kind: 'failure', step: 'implement', failureClass: 'flaky', count: 6 })
    expect(causes[0]?.features).toHaveLength(6)
    expect(causes).toContainEqual(
      expect.objectContaining({ kind: 'changes-requested', step: 'review', count: 1, features: ['long'] }),
    )
    expect(causes.find(({ kind }) => kind === 'changes-requested')?.samples?.[0]?.excerpt).toHaveLength(160)
    expect(causes.find(({ key }) => key === 'failure:implement:class-0')?.samples?.[0]?.excerpt).toHaveLength(160)
  }, 120_000)

  it('makes the shared costs of the review causes add up to the attempts they failed', async () => {
    const comments = reviewFinding({ category: 'standards', rule: 'CLAUDE.md § Comments', reviewer: 'review-quality' })
    const bug = reviewFinding({ category: 'bug', reviewer: 'review-security-bugs' })
    const handoffs = [[reviewFinding(), reviewFinding(), reviewFinding(), comments], [comments], [reviewFinding(), bug]]
    const { cwd } = await project({
      shared: {
        script: {
          pipeline: selfReviewed,
          steps: { '01:implement': handoffs.map(() => failed('review-major-findings')) },
        },
        files: Object.fromEntries(
          handoffs.map((findings, index) => [
            `.pipeline/01/implement-${index + 1}/handoff.json`,
            JSON.stringify({ findings }),
          ]),
        ),
      },
    })
    const { causes } = await digest({ cwd, createRecordReads: branchRecordReads, env: {} })
    expect(causes.map(({ key, count, attempts, findings }) => ({ key, count, attempts, findings }))).toEqual([
      { key: 'review:implement:review-tests:tests', count: 1.25, attempts: 2, findings: 4 },
      {
        key: 'review:implement:review-quality:standards:CLAUDE.md § Comments',
        count: 1.25,
        attempts: 2,
        findings: 2,
      },
      { key: 'review:implement:review-security-bugs:bug', count: 0.5, attempts: 1, findings: 1 },
    ])
    expect(causes.reduce((sum, { count }) => sum + count, 0)).toBe(handoffs.length)
  }, 120_000)

  it('keeps 20 review causes of 21, and a digest of 20 review causes under the 33,000 characters of ADR-0055', async () => {
    const findings = Array.from({ length: 21 }, (_, index) =>
      reviewFinding({
        rule: `docs/adr/0055-how-the-factory-suggests-its-own-improvements.md § Rule ${index}`,
        finding: 'f'.repeat(600),
        fix: 'x'.repeat(600),
      }),
    )
    const { cwd } = await project({
      'a-feature-name-as-long-as-the-longest-of-this-repo': {
        script: {
          pipeline: selfReviewed,
          steps: { '01:implement': [failed('review-major-findings', 'e'.repeat(600))] },
        },
        files: { '.pipeline/01/implement-1/handoff.json': JSON.stringify({ findings }) },
      },
    })
    const digested = await digest({ cwd, createRecordReads: branchRecordReads, env: {} })
    expect(digested.causes).toHaveLength(20)
    expect(digested.causes.every(({ kind, samples }) => kind === 'review' && samples?.length === 1)).toBe(true)
    expect(JSON.stringify(digested.causes).length).toBeLessThan(33_000)
  }, 120_000)

  it('lists the features in numeric order', async () => {
    const { cwd } = await project({ '11': flakyRuns, '2': flakyRuns })
    const { features, causes } = await digest({ cwd, createRecordReads: branchRecordReads, env: {} })
    expect(features).toEqual(['2', '11'])
    expect(causes[0]?.features).toEqual(['2', '11'])
  }, 120_000)

  it('dates each cause by its last occurrence across features, and samples the latest first', async () => {
    const at = (date: string) => ({
      script: { pipeline: flaky, steps: { '01:implement': [failed('flaky', `failed on ${date}`)] }, at: date },
    })
    const { cwd } = await project({
      early: at('2026-10-01T09:00:00.000Z'),
      late: at('2026-11-02T16:10:21.640Z'),
      middle: at('2026-10-15T12:00:00.000Z'),
    })
    const { causes } = await digest({ cwd, createRecordReads: branchRecordReads, env: {} })
    const flakyCause = causes.find(({ key }) => key === 'failure:implement:flaky')
    expect(flakyCause?.lastAt).toBe('2026-11-02T16:10:21.640Z')
    expect(flakyCause?.samples?.map(({ feature }) => feature)).toEqual(['late', 'middle', 'early'])
  }, 120_000)

  it('ranks a cause of more features first among causes of the same count', async () => {
    const twice = { script: { pipeline: flaky, steps: { '01:implement': [failed('alpha'), failed('alpha')] } } }
    const once = { script: { pipeline: flaky, steps: { '01:implement': [failed('beta')] } } }
    const { cwd } = await project({ 'a-solo': twice, 'b-pair-1': once, 'b-pair-2': once })
    const { causes } = await digest({ cwd, createRecordReads: branchRecordReads, env: {} })
    expect(causes.map(({ key, count, features }) => [key, count, features.length])).toEqual([
      ['failure:implement:beta', 2, 2],
      ['failure:implement:alpha', 2, 1],
    ])
  }, 120_000)

  it('keeps 3 samples of the 6 a cause holds', async () => {
    const { cwd } = await project(
      Object.fromEntries(
        Array.from({ length: 6 }, (_, index) => [
          `changed-${index}`,
          { script: { pipeline: reviewed, changes: 'No.' } },
        ]),
      ),
    )
    const { causes } = await digest({ cwd, createRecordReads: branchRecordReads, env: {} })
    const changes = causes.find(({ kind }) => kind === 'changes-requested')
    expect(changes?.count).toBe(6)
    expect(changes?.samples).toHaveLength(3)
  }, 120_000)
})

describe('optimise digest steps', () => {
  const usage = (durationMs: number, extra: object = {}) => ({ usage: { durationMs, ...extra } })

  it('profiles each step from the usage of the records, one entry per step id, the slowest first', async () => {
    const { cwd } = await project({
      first: {
        script: {
          pipeline: parking,
          steps: { '01:implement': [failed('checks-red')] },
          sessions: {
            '01:implement': [
              {
                ...usage(4000, { inputTokens: 10, outputTokens: 5, costUsd: 0.5 }),
                model: 'opus',
                tier: 'deep',
                effort: 'high',
              },
              { ...usage(2000, { inputTokens: 1, outputTokens: 1, costUsd: 0.25, aiCredits: 3 }), model: 'sonnet' },
            ],
            ':tickets': [usage(1000)],
          },
        },
      },
    })
    const { steps } = await digest({ cwd, createRecordReads: branchRecordReads, env: {} })
    expect(steps.map(({ step }) => step)).toEqual([
      'implement',
      'tickets',
      'plan',
      'sync--pull',
      'ready-for-review--describe',
      'ready-for-review--publish',
      'report',
    ])
    expect(steps[0]).toEqual({
      step: 'implement',
      attempts: 2,
      firstPassRate: 0,
      passedAfterRetryRate: 1,
      notPassedRate: 0,
      medianMs: 2000,
      p90Ms: 4000,
      totalMs: 6000,
      inputTokens: 11,
      outputTokens: 6,
      costUsd: 0.75,
      aiCredits: 3,
      models: ['opus', 'sonnet'],
      tiers: ['deep'],
      efforts: ['high'],
      withoutUsage: 0,
      withoutModel: 0,
      machines: [],
      withoutMachine: 2,
      interventions: 0,
    })
  }, 120_000)

  it('counts the attempts of records without usage in withoutUsage and gives them no duration', async () => {
    const { cwd } = await project({
      bare: { script: { pipeline: plain, sessions: { '01:report': [{ ...usage(0), model: 'opus' }] } } },
      timed: {
        script: {
          pipeline: plain,
          sessions: { '01:implement': [usage(3000)], '01:report': [{ ...usage(0), model: 'opus' }] },
        },
      },
    })
    const { steps } = await digest({ cwd, createRecordReads: branchRecordReads, env: {} })
    expect(steps.find(({ step }) => step === 'implement')).toEqual({
      step: 'implement',
      attempts: 2,
      firstPassRate: 1,
      passedAfterRetryRate: 0,
      notPassedRate: 0,
      medianMs: 3000,
      p90Ms: 3000,
      totalMs: 3000,
      models: [],
      tiers: [],
      efforts: [],
      withoutUsage: 1,
      withoutModel: 2,
      machines: [],
      withoutMachine: 2,
      interventions: 0,
    })
    expect(steps.find(({ step }) => step === 'tickets')).toEqual({
      step: 'tickets',
      attempts: 2,
      firstPassRate: 1,
      passedAfterRetryRate: 0,
      notPassedRate: 0,
      totalMs: 0,
      models: [],
      tiers: [],
      efforts: [],
      withoutUsage: 2,
      withoutModel: 2,
      machines: [],
      withoutMachine: 2,
      interventions: 0,
    })
  }, 120_000)

  it('profiles only the features whose records hold models, and counts their attempts without one in withoutModel', async () => {
    const { cwd } = await project({
      bare: { script: { pipeline: plain, sessions: { '01:implement': [usage(9000)] } } },
      modelled: { script: { pipeline: plain, sessions: { '01:implement': [{ ...usage(0), model: 'opus' }] } } },
    })
    const { features, profiled, steps } = await digest({ cwd, createRecordReads: branchRecordReads, env: {} })
    expect(features).toEqual(['bare', 'modelled'])
    expect(profiled).toEqual(['modelled'])
    expect(
      steps
        .map(({ step, attempts, withoutModel }) => ({ step, attempts, withoutModel }))
        .toSorted((a, b) => a.step.localeCompare(b.step)),
    ).toEqual([
      { step: 'implement', attempts: 1, withoutModel: 0 },
      { step: 'plan', attempts: 1, withoutModel: 1 },
      { step: 'report', attempts: 2, withoutModel: 2 },
      { step: 'tickets', attempts: 1, withoutModel: 1 },
    ])
  }, 120_000)

  it('leaves out the steps of the features the digest does not analyse', async () => {
    const { cwd } = await project({
      looped: { script: { pipeline: plain, name: 'optimise', sessions: { '01:implement': [usage(5000)] } } },
      kept: { script: { pipeline: plain, sessions: { '01:report': [{ ...usage(0), model: 'opus' }] } } },
    })
    const implement = (await digest({ cwd, createRecordReads: branchRecordReads, env: {} })).steps.find(
      ({ step }) => step === 'implement',
    )
    expect(implement).toMatchObject({ attempts: 1, totalMs: 0, withoutUsage: 1 })
  }, 120_000)

  it('counts a crash as an attempt with the usage it holds', async () => {
    const { cwd } = await project({
      crashed: {
        script: {
          pipeline: plain,
          steps: { '01:implement': [new Error('died')] },
          sessions: { '01:implement': [usage(7000)], '01:report': [{ ...usage(0), model: 'opus' }] },
        },
      },
    })
    const implement = (await digest({ cwd, createRecordReads: branchRecordReads, env: {} })).steps.find(
      ({ step }) => step === 'implement',
    )
    expect(implement).toMatchObject({ attempts: 2, firstPassRate: 0, totalMs: 7000, withoutUsage: 1 })
  }, 120_000)

  it('gives each step the count of its decisions and the share whose choice a human kept', async () => {
    const decision = (id: string, choice: string) => ({
      id: DecisionId.parse(id),
      question: `${id}?`,
      choice,
      why: 'x',
    })
    const { cwd } = await project({
      decided: {
        script: {
          pipeline: plain,
          steps: {
            '01:implement': [
              { result: 'passed', decisions: [decision('currency', 'EUR'), decision('rounding', 'half-up')] },
              { result: 'passed', decisions: [decision('layout', 'table'), decision('locale', 'fr')] },
            ],
          },
          sessions: { '01:implement': [{ ...usage(1000), model: 'opus' }] },
          settles: [
            {
              type: 'decisions.answered',
              answers: new Map([
                [DecisionId.parse('currency'), 'USD'],
                [DecisionId.parse('rounding'), 'half-up'],
              ]),
            },
            { type: 'decisions.confirmed' },
          ],
        },
      },
    })
    const { steps } = await digest({ cwd, createRecordReads: branchRecordReads, env: {} })
    expect(steps.find(({ step }) => step === 'implement')).toMatchObject({
      attempts: 2,
      decisions: { count: 4, keptShare: 0.75 },
    })
    expect(steps.find(({ step }) => step === 'report')).not.toHaveProperty('decisions')
  }, 120_000)

  it('gives each step the machine usage of its records, one row per runner, platform and method', async () => {
    const coder = { runner: 'coder', platform: 'linux', method: 'pss-smaps' }
    const measured = (cpuMs: number, machine: object) => usage(1000, { cpuMs, peakMemoryBytes: cpuMs * 1000, machine })
    const { cwd } = await project({
      remote: {
        script: { pipeline: plain, sessions: { '01:implement': [{ ...measured(300, coder), model: 'opus' }] } },
      },
      laptop: {
        script: {
          pipeline: plain,
          sessions: {
            '01:implement': [
              { ...measured(80, { runner: 'local', platform: 'macos', method: 'footprint' }), model: 'opus' },
            ],
          },
        },
      },
      older: { script: { pipeline: plain, sessions: { '01:implement': [{ ...usage(1000), model: 'opus' }] } } },
    })
    const implement = (await digest({ cwd, createRecordReads: branchRecordReads, env: {} })).steps.find(
      ({ step }) => step === 'implement',
    )
    expect(implement).toMatchObject({
      attempts: 3,
      withoutUsage: 0,
      withoutMachine: 1,
      machines: [
        {
          ...coder,
          attempts: 1,
          withoutMeasure: { cpuMs: 0, peakMemoryBytes: 0 },
          cpuMs: { median: 300, max: 300 },
          peakMemoryBytes: { median: 300_000, max: 300_000 },
        },
        {
          runner: 'local',
          platform: 'macos',
          method: 'footprint',
          attempts: 1,
          withoutMeasure: { cpuMs: 0, peakMemoryBytes: 0 },
          cpuMs: { median: 80, max: 80 },
          peakMemoryBytes: { median: 80_000, max: 80_000 },
        },
      ],
    })
  }, 120_000)
})

describe('optimise digest of write scope checks', () => {
  it('does not count a scope check that fails as a crash, and counts each check that finds a write outside the scope as a failure', async () => {
    const scratch = await project({
      checked: { script: { pipeline: scopedCheck, retryAfter: 1, workingCopy: gitFailingThenOutside() } },
    })
    const digested = await digest({ cwd: scratch.cwd, createRecordReads: branchRecordReads, env: {} })
    expect(digested.causes.map(({ kind }) => kind)).toEqual(['failure', 'exhausted'])
    expect(digested.causes[0]).toMatchObject({
      count: 2,
      samples: [
        { attempt: 1, excerpt: expect.stringContaining('docs/out.md'), record: expect.stringMatching(/log\.jsonl:4$/) },
        { attempt: 2, excerpt: expect.stringContaining('docs/out.md'), record: expect.stringMatching(/log\.jsonl:6$/) },
      ],
    })
  }, 60_000)
})

describe('optimise digest of a ticket whose outcomes hold open questions', () => {
  it('digests the failures of a ticket whose outcomes hold open questions instead of decisions', async () => {
    const asked = '"openQuestions":[{"id":"currency","question":"Which currency?"}]'
    const scratch = await project({
      asked: {
        script: { pipeline: plain, steps: { '01:implement': [failed('checks-red'), failed('checks-red')] } },
        tamper: (text) => text.replaceAll('"decisions":[]', asked),
      },
    })

    const { features, skipped, causes } = await digest({
      cwd: scratch.cwd,
      createRecordReads: branchRecordReads,
      env: {},
    })

    expect(recordFile(scratch.cwd, 'docs/features/asked/.pipeline/01/log.jsonl')).toContain(asked)
    expect([features, skipped]).toEqual([['asked'], []])
    expect(causes.map(({ key, count }) => ({ key, count }))).toEqual([
      { key: 'failure:implement:checks-red', count: 2 },
    ])
  }, 60_000)
})

describe('optimise digest follow-up', () => {
  const dated = (cwd: string, { date, args }: { date: string; args: string[] }) =>
    // biome-ignore lint/style/noProcessEnv: git dates a commit by its environment only, and runs on the machine's PATH
    execFileSync('git', args, { cwd, env: { ...process.env, GIT_COMMITTER_DATE: date } })

  const steady = PipelineSchema.parse({
    upstream: aLinearUpstream('plan'),
    downstream: { start: 'report', steps: { report: { prompt: 'report', onPass: 'DONE' } } },
    delivery: {
      graphs: {
        ticket: {
          maxFailures: 30,
          steps: { implement: { prompt: 'implement', onPass: 'report' }, report: { prompt: 'report', onPass: 'DONE' } },
        },
      },
    },
  })
  const Since = '2026-10-06T00:00:00.000Z'
  const weighed = { tradeoff: 'More context.', expectedGain: 'Fewer failures.', watch: 'The cause stays away.' }
  const fields: Record<string, object> = {
    changed: { files: ['.factory/slots/context.sources.md'], ...weighed },
    unproven: { commit: 'a0f3398e', since: Since, ...weighed },
    fixed: { commit: 'a0f3398e', since: Since, watch: weighed.watch },
    none: { reason: 'minor' },
  }
  const entry = (key: string, action: string) => ({
    lens: key.startsWith('usage:') ? 'usage' : 'failures',
    key,
    id: key.replaceAll(':', '-'),
    summary: 'A root cause.',
    rank: action === 'none' ? 'minor' : 'major',
    cost: '2 attempts, 1 feature',
    change: 'A change.',
    action,
    ...fields[action],
  })
  const optimised = (analysedAt: string, causes: object[]) => ({
    'optimise.json': JSON.stringify({ analysedAt, causes }),
  })
  const at = (date: string) => `2026-10-${date}T10:00:00.000Z`

  let digested: Digest
  // WARNING: building the records spawns dozens of git processes, too slow for the default timeout when the suite runs in parallel.
  beforeAll(async () => {
    const { cwd } = await project({
      first: {
        script: {
          pipeline: steady,
          at: at('01'),
          steps: { '01:implement': [failed('flaky'), failed('checks-red', 'The checks stay red.')] },
        },
        files: optimised('2026-10-05T00:00:00.000Z', [
          entry('failure:implement:checks-red', 'changed'),
          entry('failure:implement:flaky', 'unproven'),
          entry('crash:implement', 'fixed'),
          entry('failure:review:lost', 'unproven'),
          entry('failure:implement:old', 'changed'),
        ]),
        committedAt: '2026-10-06T00:00:00Z',
        earlierCopyAt: '2026-09-01T00:00:00Z',
      },
      'later-1': { script: { pipeline: steady, at: at('10') } },
      'later-2': { script: { pipeline: steady, at: at('12') } },
      recurring: {
        script: {
          pipeline: steady,
          at: at('12'),
          steps: { '01:implement': [failed('checks-red', 'The checks stay red again.')] },
        },
        files: optimised('2026-10-15T00:00:00.000Z', []),
      },
      'run-2': {
        script: { pipeline: steady, at: at('01') },
        files: optimised('2026-10-20T00:00:00.000Z', [entry('failure:implement:old', 'none')]),
      },
      'run-3': {
        script: { pipeline: steady, at: at('01') },
        files: optimised('2026-10-25T00:00:00.000Z', [
          entry('usage:implement', 'unproven'),
          { ...entry('failure:plan:slow', 'unproven'), since: '2026-10-11T00:00:00.000Z' },
        ]),
      },
      'analysed-garbled': {
        script: { pipeline: steady, at: at('11') },
        files: optimised('2026-10-01T00:00:00.000Z', []),
        tamper: (text) => `<<<<<<< HEAD\n${text}`,
      },
      'old-format': {
        script: { pipeline: steady, at: at('10') },
        files: {
          'optimise.json': JSON.stringify({
            analysedAt: '2026-10-30T00:00:00.000Z',
            causes: [
              { ...entry('failure:implement:flaky', 'none'), key: undefined, step: 'implement', failureClass: 'flaky' },
            ],
          }),
        },
      },
    })
    digested = await digest({ cwd, createRecordReads: branchRecordReads, env: {} })
  }, 120_000)

  const followUpOf = (key: string) => digested.followUps.find((one) => one.key === key)

  it('lists the latest changed or unproven entry of each key, and no key whose latest entry is fixed or none', () => {
    expect(digested.followUps.map(({ key }) => key).toSorted()).toEqual([
      'failure:implement:checks-red',
      'failure:implement:flaky',
      'failure:plan:slow',
      'failure:review:lost',
      'usage:implement',
    ])
  })

  it('reports a cause recurred when an attempt of a feature run after the date of its file failed by it', () => {
    expect(followUpOf('failure:implement:checks-red')).toEqual({
      key: 'failure:implement:checks-red',
      action: 'changed',
      date: '2026-10-06T00:00:00.000Z',
      attempts: 5,
      occurrences: 1,
      runsSince: 3,
      verdict: 'recurred',
    })
  })

  it('brings a recurred cause back among the live causes with its occurrences after the date only', () => {
    expect(digested.causes).toEqual([
      {
        key: 'failure:implement:checks-red',
        kind: 'failure',
        step: 'implement',
        failureClass: 'checks-red',
        count: 1,
        features: ['recurring'],
        lastAt: at('12'),
        samples: [
          {
            feature: FeatureName.parse('recurring'),
            ticket: FIRST,
            attempt: 1,
            record: expect.stringMatching(/^docs\/features\/recurring\/\.pipeline\/01\/log\.jsonl:\d+$/),
            excerpt: 'The checks stay red again.',
          },
        ],
      },
    ])
  })

  it('ranks a recurred cause among 20 live causes by its occurrences after the date, within the bound of 20', async () => {
    const classes = Array.from({ length: 20 }, (_, index) => failed(`class-${index}`))
    const { cwd } = await project({
      first: {
        script: {
          pipeline: steady,
          at: at('01'),
          steps: { '01:implement': [...Array.from({ length: 5 }, () => failed('flaky')), failed('checks-red')] },
        },
        files: optimised('2026-10-05T00:00:00.000Z', [
          entry('failure:implement:checks-red', 'changed'),
          entry('failure:implement:flaky', 'changed'),
        ]),
        committedAt: '2026-10-06T00:00:00Z',
      },
      recurring: {
        script: {
          pipeline: steady,
          at: at('12'),
          steps: {
            '01:implement': [failed('checks-red'), failed('checks-red'), failed('checks-red'), failed('flaky')],
          },
        },
        files: optimised('2026-10-15T00:00:00.000Z', []),
      },
      'many-1': { script: { pipeline: steady, at: at('12'), steps: { '01:implement': classes } } },
      'many-2': { script: { pipeline: steady, at: at('12'), steps: { '01:implement': classes } } },
    })
    const { causes, followUps } = await digest({ cwd, createRecordReads: branchRecordReads, env: {} })
    expect(
      followUps
        .map(({ key, occurrences, verdict }) => ({ key, occurrences, verdict }))
        .toSorted((a, b) => a.key.localeCompare(b.key)),
    ).toEqual([
      { key: 'failure:implement:checks-red', occurrences: 3, verdict: 'recurred' },
      { key: 'failure:implement:flaky', occurrences: 1, verdict: 'recurred' },
    ])
    expect(causes).toHaveLength(20)
    expect(causes[0]).toMatchObject({ key: 'failure:implement:checks-red', count: 3, features: ['recurring'] })
    expect(causes.slice(1).every(({ count, features }) => count === 2 && features.length === 2)).toBe(true)
    expect(causes.map(({ key }) => key)).not.toContain('failure:implement:flaky')
  }, 120_000)

  it('resolves an unproven cause after 3 attempts of its step since its date, its failures before the date left out', () => {
    expect(followUpOf('failure:implement:flaky')).toEqual({
      key: 'failure:implement:flaky',
      action: 'unproven',
      date: Since,
      attempts: 5,
      occurrences: 0,
      runsSince: 3,
      verdict: 'resolved',
    })
  })

  it('keeps pending a cause with 2 attempts of its step in the features run after its since', () => {
    expect(followUpOf('failure:plan:slow')).toMatchObject({
      date: '2026-10-11T00:00:00.000Z',
      attempts: 2,
      occurrences: 0,
      runsSince: 0,
      verdict: 'pending',
    })
  })

  it('expires a cause below 3 attempts at the 3rd optimise run after its entry', () => {
    expect(followUpOf('failure:review:lost')).toMatchObject({ attempts: 0, runsSince: 3, verdict: 'expired' })
  })

  it('keeps a usage key pending though its step ran 3 attempts since its date', () => {
    expect(followUpOf('usage:implement')).toMatchObject({ attempts: 5, occurrences: 0, verdict: 'pending' })
  })

  it('follows a changed entry from the merge that brought its optimise.json to the base branch, not from the commit that wrote it', async () => {
    const { cwd, git } = await project({ 'merged-late': { script: { pipeline: steady, at: at('01') } } })
    git('checkout', '-q', '-b', 'optimise/merged-late')
    mkdirSync(join(cwd, 'docs/features/merged-late'), { recursive: true })
    writeFileSync(
      join(cwd, 'docs/features/merged-late/optimise.json'),
      optimised('2026-10-05T00:00:00.000Z', [entry('failure:implement:flaky', 'changed')])['optimise.json'] ?? '',
    )
    git('add', '-A')
    dated(cwd, { date: '2026-10-05T00:00:00Z', args: ['commit', '-qm', 'analysis of merged-late'] })
    git('checkout', '-q', 'main')
    dated(cwd, {
      date: '2026-10-09T00:00:00Z',
      args: ['merge', '-q', '--no-ff', '-m', 'merges the analysis of merged-late', 'optimise/merged-late'],
    })
    git('push', '-q', 'origin', 'main')
    const { followUps } = await digest({ cwd, createRecordReads: branchRecordReads, env: {} })
    expect(followUps).toEqual([
      expect.objectContaining({ key: 'failure:implement:flaky', date: '2026-10-09T00:00:00.000Z' }),
    ])
  }, 60_000)

  it('follows a changed entry from the latest commit that modifies its optimise.json on the base branch, a failure before it not recurring', async () => {
    const { cwd, git } = await project({
      replaced: { script: { pipeline: steady, at: at('01') } },
      between: { script: { pipeline: steady, at: at('07'), steps: { '01:implement': [failed('flaky')] } } },
    })
    const commitAt = (date: string, analysedAt: string) => {
      writeFileSync(
        join(cwd, 'docs/features/replaced/optimise.json'),
        optimised(analysedAt, [entry('failure:implement:flaky', 'changed')])['optimise.json'] ?? '',
      )
      git('add', '-A')
      dated(cwd, { date, args: ['commit', '-qm', `analysis of replaced at ${date}`] })
    }
    mkdirSync(join(cwd, 'docs/features/replaced'), { recursive: true })
    commitAt('2026-10-05T00:00:00Z', '2026-10-05T00:00:00.000Z')
    commitAt('2026-10-09T00:00:00Z', '2026-10-09T00:00:00.000Z')
    git('push', '-q', 'origin', 'main')
    const { followUps } = await digest({ cwd, createRecordReads: branchRecordReads, env: {} })
    expect(followUps).toEqual([
      {
        key: 'failure:implement:flaky',
        action: 'changed',
        date: '2026-10-09T00:00:00.000Z',
        attempts: 0,
        occurrences: 0,
        runsSince: 0,
        verdict: 'pending',
      },
    ])
  }, 60_000)

  it('analyses again a feature whose optimise.json has the old format, follows none of its entries, and counts its attempts', () => {
    expect(digested.skipped).toEqual([])
    expect(digested.features).toEqual(['later-1', 'later-2', 'old-format'])
    expect(followUpOf('failure:implement:flaky')).toMatchObject({ action: 'unproven', attempts: 5 })
  })

  it('leaves an analysed feature whose records cannot be parsed out of the skipped features', () => {
    expect(digested.skipped.map(({ feature }) => feature)).not.toContain('analysed-garbled')
  })
})
