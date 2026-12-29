import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { DEFAULT_BRANCH_NAMING } from '@bernard/contracts/config/branch-naming'
import { FeatureName, TicketId } from '@bernard/contracts/ids'
import { PipelineSchema } from '@bernard/contracts/pipeline/pipeline'
import type { FactoryVersion } from '@bernard/contracts/record/record'
import { StepCrash, type WorkingCopy } from '@bernard/orchestrator/ports'
import { type RecordOwner, recordLog } from '@bernard/orchestrator/record/layout'
import { startFeature } from '@bernard/orchestrator/record/record'
import type { HumanEvent } from '@bernard/orchestrator/status/answer'
import type { Session, StepOutcome, StepRequest, StepRun } from '@bernard/orchestrator/step/step'
import { aLinearUpstream } from '@bernard/testing/feature'
import { expect, vi } from 'vitest'
import { waitFor } from 'xstate'
import { type ScratchProject, scratchProject } from '#cli-test/helpers/projects/scratch-project.ts'
import { commitRecordsOnRemote } from './records-on-remote.ts'

export const CONFIG = `export default {
  harness: 'claude-code',
  project: { name: 'Optimise' },
  adapters: { forge: { type: 'github' }, runner: { type: 'coder', template: 'any', repo: 'any' } },
}
`

export const AT = '2026-10-20T10:00:00.000Z'

export const FIRST = TicketId.parse('01')
export const SECOND = TicketId.parse('02')

export const reviewed = PipelineSchema.parse({
  upstream: aLinearUpstream('plan'),
  delivery: {
    graphs: {
      ticket: {
        steps: {
          implement: { prompt: 'implement', onPass: 'validate', maxFailures: 1, onExhausted: 'validate' },
          validate: { prompt: 'validate', onPass: 'review' },
          review: { gate: true, onPass: 'report', onChanges: 'implement' },
          report: { prompt: 'report', onPass: 'DONE' },
        },
      },
    },
  },
})

/** A downstream that ends on `report` through a segment: step ids are one namespace with the ticket graph's `report`. */
const WRAP_UP = { start: 'wrap-up', steps: { 'wrap-up': { segment: 'wrap-up', exits: { done: 'DONE' } } } }

const WRAP_UP_SEGMENT = {
  'wrap-up': { start: 'report', exits: ['done'], steps: { report: { prompt: 'report', onPass: 'done' } } },
}

export const plain = PipelineSchema.parse({
  upstream: aLinearUpstream('plan'),
  downstream: WRAP_UP,
  delivery: {
    segments: WRAP_UP_SEGMENT,
    graphs: {
      ticket: {
        steps: { implement: { prompt: 'implement', onPass: 'report' }, report: { prompt: 'report', onPass: 'DONE' } },
      },
    },
  },
})

export const parking = PipelineSchema.parse({
  upstream: aLinearUpstream('plan'),
  delivery: {
    graphs: {
      ticket: {
        steps: {
          implement: { prompt: 'implement', onPass: 'report', maxFailures: 2 },
          report: { prompt: 'report', onPass: 'DONE' },
        },
      },
    },
  },
})

export const scopedCheck = PipelineSchema.parse({
  upstream: aLinearUpstream('plan'),
  delivery: {
    graphs: {
      ticket: {
        steps: {
          implement: { prompt: 'implement', onPass: 'report', maxFailures: 1, onExhausted: 'report' },
          report: { prompt: 'report', onPass: 'DONE' },
        },
      },
    },
  },
  scopes: { implement: { write: ['src/**'] } },
})

export const ticketGraph = ({
  step = 'implement',
  maxFailures,
  handoff,
}: {
  step?: string
  maxFailures?: number
  handoff?: string
} = {}) =>
  PipelineSchema.parse({
    upstream: aLinearUpstream('plan'),
    downstream: WRAP_UP,
    delivery: {
      segments: WRAP_UP_SEGMENT,
      graphs: {
        ticket: {
          start: step,
          ...(maxFailures !== undefined && { maxFailures }),
          steps: {
            [step]: { prompt: step, onPass: 'report', ...(handoff !== undefined && { handoff }) },
            report: { prompt: 'report', onPass: 'DONE' },
          },
        },
      },
    },
  })

export type Outcome = StepOutcome | Error | 'hang'

export interface Script {
  pipeline: typeof plain
  name?: string
  tickets?: TicketId[]
  steps?: Record<string, Outcome[]>
  sessions?: Record<string, Session[]>
  changes?: string
  retryAfter?: number
  settles?: HumanEvent[]
  at?: string
  workingCopy?: WorkingCopy
  trackerKey?: string
  input?: string
  factory?: FactoryVersion
}

const isBlocked = (outcome: Outcome | undefined) =>
  typeof outcome === 'object' && !(outcome instanceof Error) && outcome.result === 'blocked'

export const failed = (failureClass: string, error?: string): StepOutcome => ({
  result: 'failed',
  failureClass,
  ...(error !== undefined && { error }),
  decisions: [],
})
export const unclassified: StepOutcome = { result: 'failed', decisions: [] }

export interface Fixture {
  script: Script
  /** Files of the feature's folder: those of its `.pipeline/` go to the records branch, the others, such as its `optimise.json`, to the base branch. */
  files?: Record<string, string>
  committedAt?: string
  tamper?: (ticketLog: string) => string
  /** Writes the lines of the records without their `at`. */
  untimed?: boolean
  /** When a first copy of the feature's documents was committed to `main`, then deleted before they were committed again at `committedAt`. */
  earlierCopyAt?: string
  /** Code branches pushed to the remote and never merged into `main`, as those of a feature that ends on its report. */
  unmergedBranches?: string[]
}

/** A project whose remote holds each feature's records on the records branch, and its documents on `main`. */
export async function mergedProject(features: Record<string, Fixture>): Promise<ScratchProject> {
  const scratch = scratchProject({ config: CONFIG })
  const { cwd, git } = scratch
  for (const [
    name,
    {
      script,
      files = {},
      committedAt,
      earlierCopyAt,
      tamper = (text: string) => text,
      untimed = false,
      unmergedBranches = [],
    },
  ] of Object.entries(features)) {
    const feature = FeatureName.parse(name)
    const logs = await recordsOf(feature, script)
    const ticketLog = recordLog('docs/features', { feature, ticket: FIRST })
    const documents = Object.entries(files).map(([file, text]) => [`docs/features/${name}/${file}`, text] as const)
    commitRecordsOnRemote(cwd, {
      files: Object.fromEntries([
        ...[...logs].map(([path, text]) => {
          const written = path === ticketLog ? tamper(text) : text
          return [path, untimed ? written.replaceAll(/"at":"[^"]*",/g, '') : written]
        }),
        ...documents.filter(([path]) => path.includes('/.pipeline/')),
      ]),
      message: `records of ${name}`,
    })
    const onBase = documents.filter(([path]) => !path.includes('/.pipeline/'))
    for (const [path, text] of onBase) {
      mkdirSync(dirname(join(cwd, path)), { recursive: true })
      writeFileSync(join(cwd, path), text)
    }
    if (onBase.length > 0 && earlierCopyAt !== undefined) {
      git('add', '-A')
      execFileSync('git', ['commit', '-qm', `first documents of ${name}`], {
        cwd,
        // biome-ignore lint/style/noProcessEnv: git dates a commit by its environment only, and runs on the machine's PATH
        env: { ...process.env, GIT_COMMITTER_DATE: earlierCopyAt },
      })
      git('rm', '-q', ...onBase.map(([path]) => path))
      git('commit', '-qm', `deletes the documents of ${name}`)
      for (const [path, text] of onBase) {
        mkdirSync(dirname(join(cwd, path)), { recursive: true })
        writeFileSync(join(cwd, path), text)
      }
    }
    if (onBase.length > 0) {
      git('add', '-A')
      execFileSync('git', ['commit', '-qm', `documents of ${name}`], {
        cwd,
        // biome-ignore lint/style/noProcessEnv: git dates a commit by its environment only, and runs on the machine's PATH
        env: { ...process.env, ...(committedAt !== undefined && { GIT_COMMITTER_DATE: committedAt }) },
      })
    }
    for (const branch of unmergedBranches) {
      git('checkout', '-q', '-b', branch, 'main')
      git('commit', '-q', '--allow-empty', '-m', `code of ${branch}`)
      git('checkout', '-q', 'main')
    }
  }
  git('push', '-q', '--all', 'origin')
  return scratch
}

export async function recordsOf(feature: FeatureName, script: Script): Promise<Map<string, string>> {
  const logs = new Map<string, string>()
  const append = async (owner: RecordOwner, line: object) => {
    const path = recordLog('docs/features', owner)
    logs.set(path, `${logs.get(path) ?? ''}${JSON.stringify({ at: script.at ?? AT, ...line })}\n`)
  }
  const ticketIds = script.tickets ?? [FIRST]
  const tickets = ticketIds.map((id, index) => ({
    id,
    dependsOn: ticketIds.slice(index - 1, index),
  }))
  const calls = new Map<string, number>()
  const hangs = Object.values(script.steps ?? {})
    .flat()
    .filter((outcome) => outcome === 'hang').length
  const blockedResults = Object.values(script.steps ?? {})
    .flat()
    .filter(isBlocked).length
  let hung = 0
  let returnedBlocked = 0
  const run = await startFeature({
    name: script.name ?? 'default',
    feature,
    naming: DEFAULT_BRANCH_NAMING,
    pipeline: script.pipeline,
    ...(script.trackerKey !== undefined && { trackerKey: script.trackerKey }),
    ...(script.input !== undefined && { input: script.input }),
    ...(script.factory !== undefined && { factory: script.factory }),
    append,
    runner: {
      ...(script.workingCopy !== undefined && { workingCopy: script.workingCopy }),
      run: (request: StepRequest): Promise<StepRun> => {
        const key = `${request.ticket ?? ''}:${request.step}`
        const call = calls.get(key) ?? 0
        calls.set(key, call + 1)
        const outcome = script.steps?.[`${request.ticket ?? ''}:${request.step}`]?.[call]
        if (outcome === 'hang') {
          hung += 1
          return new Promise(() => {})
        }
        const session = script.sessions?.[`${request.ticket ?? ''}:${request.step}`]?.[call]
        if (outcome instanceof Error) {
          return Promise.reject(session === undefined ? outcome : new StepCrash(outcome.message, session))
        }
        returnedBlocked += Number(isBlocked(outcome))
        return Promise.resolve({
          ...(session !== undefined && { session }),
          outcome: outcome ?? { result: 'passed', decisions: [], ...(request.step === 'tickets' && { tickets }) },
        })
      },
    },
  })
  run.actor.start()
  const logOf = (ticket: TicketId) => logs.get(recordLog('docs/features', { feature, ticket })) ?? ''
  const reviews = (ticket: TicketId) =>
    logOf(ticket)
      .split('\n')
      .filter((line) => line.includes('"step":"validate"')).length
  if (script.changes !== undefined) {
    await vi.waitFor(() => expect(reviews(FIRST)).toBe(1), { timeout: 5000 })
    await run.settled()
    await run.send({
      type: 'ticket',
      ticket: FIRST,
      event: { type: 'gate.changesRequested', feedback: script.changes },
    })
    await vi.waitFor(() => expect(reviews(FIRST)).toBe(2), { timeout: 5000 })
    await run.settled()
    await run.send({ type: 'ticket', ticket: FIRST, event: { type: 'pr.merged' } })
  }
  const implemented = () =>
    logOf(FIRST)
      .split('\n')
      .filter((line) => line.includes('"kind":"result"') && line.includes('"step":"implement"')).length
  for (const [index, event] of (script.settles ?? []).entries()) {
    await vi.waitFor(() => expect(implemented()).toBe(index + 1), { timeout: 5000 })
    await run.settled()
    await run.send({ type: 'ticket', ticket: FIRST, event })
  }
  if (script.retryAfter !== undefined) {
    await vi.waitFor(() => expect(implemented()).toBe(script.retryAfter), { timeout: 5000 })
    await run.settled()
    await run.send({ type: 'ticket', ticket: FIRST, event: { type: 'retry' } })
  }
  if (hangs + blockedResults === 0) {
    await waitFor(run.actor, (s) => s.status === 'done', { timeout: 5000 })
  } else {
    await vi.waitFor(() => expect(hung + returnedBlocked).toBe(hangs + blockedResults), { timeout: 5000 })
  }
  await run.settled()
  run.actor.stop()
  return logs
}
