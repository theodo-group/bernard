import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ActorId } from '@bernard/contracts/actor-id'
import { BranchName, FeatureName, HandoffName } from '@bernard/contracts/ids'
import { PipelineSchema } from '@bernard/contracts/pipeline/pipeline'
import { AttemptRef } from '@bernard/contracts/step/attempt-ref'
import type { HarnessDriver } from '@bernard/orchestrator/ports'
import type { RecordLine } from '@bernard/orchestrator/record/layout'
import type { StepRequest } from '@bernard/orchestrator/step/step'
import { id } from '@bernard/testing/ids'
import { describe, expect, it } from 'vitest'
import { createBranchRecords } from '#cli/adapters/git/records.ts'
import { createSecrets } from '#cli/secrets.ts'
import { appendThroughRecords } from '#cli/session/append-record.ts'
import { fake } from '#cli-test/helpers/fakes/coder-checkout.ts'
import { git } from '#cli-test/helpers/machine/git.ts'
import {
  featureStep,
  localRunner,
  project,
  remoteOf,
  step,
  worktree,
} from '#cli-test/helpers/projects/local-project.ts'

const BRANCH = 'bernard/records'
const FEATURE = FeatureName.parse('invoices')
const TICKET = ActorId.forTicket(FEATURE, id.FIRST_TICKET)
const ATTEMPT = 'docs/features/invoices/.pipeline/01/implement-1'
const outcome = { result: 'passed' as const, decisions: [] }

/** A session that writes nothing but the handoff the runner keeps for it. */
const quiet: HarnessDriver = {
  model: () => undefined,
  effort: () => undefined,
  command: () => ['true'],
  environment: () => ({}),
  answer: () => ({ outcome, handoff: { summary: 'done' } }),
  readable: () => ({}),
}

const adapterOn = (root: string) =>
  createBranchRecords(
    { branch: BRANCH },
    { root, scratch: 'tmp/factory', features: 'docs/features', secrets: createSecrets([]), env: {}, onFatal: () => {} },
  )

const subjects = (remote: string) => git(remote, 'log', '--format=%s', BRANCH).split('\n')
const filesOfLastCommit = (remote: string) => git(remote, 'show', '--name-only', '--format=', BRANCH).split('\n')

describe.each([
  ['a ticket cut from the feature’s branch, as under per-feature', 'feat/invoices'],
  ['a ticket cut from the base branch, as under per-ticket', 'main'],
])('the working copies of the code, for %s', (_title, base) => {
  it('hold no record after a step: nothing to commit, and no branch carries one', async () => {
    const root = project()
    git(root, 'branch', 'feat/invoices', 'main')
    git(root, 'push', '-q', 'origin', 'feat/invoices')
    const runner = await localRunner(root, { session: quiet }).ready
    await runner.run(featureStep({ handoffDir: 'docs/features/invoices/.pipeline/feature/plan-1' }))
    await runner.run(step({ baseBranch: BranchName.parse(base), handoffDir: ATTEMPT }))

    expect(JSON.parse(readFileSync(join(worktree(root, id.FIRST_TICKET), ATTEMPT, 'handoff.json'), 'utf8'))).toEqual({
      summary: 'done',
    })
    for (const where of [worktree(root), worktree(root, id.FIRST_TICKET)]) {
      expect(git(where, 'status', '--porcelain')).toBe('')
      expect(git(where, 'ls-tree', '-r', '--name-only', 'HEAD')).not.toContain('.pipeline')
    }
  })
})

describe('the documents of an upstream step', () => {
  it('commit the documents of a passed plan on the feature’s branch, and no record', async () => {
    const root = project()
    const runner = await localRunner(root, { session: quiet }).ready
    await runner.run(featureStep({ handoffDir: 'docs/features/invoices/.pipeline/feature/plan-1' }))
    mkdirSync(join(worktree(root), 'docs/features/invoices'), { recursive: true })
    writeFileSync(join(worktree(root), 'docs/features/invoices/plan.md'), 'the plan\n')

    await runner.publishDocuments(FEATURE, {
      kind: 'result',
      step: id.defaultStep('plan'),
      attempt: 1,
      outcome: { ...outcome, slug: 'pay' },
    })

    expect(git(remoteOf(root), 'ls-tree', '-r', '--name-only', 'feat/invoices-pay')).toContain(
      'docs/features/invoices/plan.md',
    )
    expect(git(remoteOf(root), 'ls-tree', '-r', '--name-only', 'feat/invoices-pay')).not.toContain('.pipeline')
    expect(git(worktree(root), 'status', '--porcelain')).toBe('')
  })
})

describe('the lines that close an attempt, written through the port', () => {
  const result: RecordLine = { kind: 'result', step: id.defaultStep('implement'), attempt: 1, outcome }

  async function written() {
    const root = project()
    const runner = await localRunner(root, { session: quiet }).ready
    await runner.run(step({ handoffDir: ATTEMPT }))
    const records = adapterOn(root)
    const warnings: string[] = []
    const append = appendThroughRecords({
      runner,
      records,
      features: 'docs/features',
      warn: (line) => warnings.push(line),
    })
    const dir = join(worktree(root, id.FIRST_TICKET), ATTEMPT)
    return { root, runner, records, append, dir, warnings }
  }

  it.each<[string, RecordLine]>([
    ['result', result],
    ['scope', { kind: 'scope', step: id.defaultStep('implement'), attempt: 1, outcome }],
    ['crash', { kind: 'crash', step: id.defaultStep('implement'), attempt: 1, error: 'stopped' }],
  ])('commit the %s line with the handoff and the files of the attempt, in one commit', async (_kind, line) => {
    const { root, records, append, dir } = await written()
    writeFileSync(join(dir, 'out-of-scope.patch'), 'a patch\n')
    writeFileSync(join(dir, 'pull-request.md'), 'the body\n')

    await append(TICKET, line)
    await records.settled()

    expect(subjects(remoteOf(root))).toHaveLength(1)
    expect(filesOfLastCommit(remoteOf(root)).sort()).toEqual([
      `${ATTEMPT}/handoff.json`,
      `${ATTEMPT}/out-of-scope.patch`,
      `${ATTEMPT}/pull-request.md`,
      'docs/features/invoices/.pipeline/01/log.jsonl',
    ])
  })

  it('commit a line that closes no attempt with the log alone', async () => {
    const { root, records, append } = await written()

    await append(TICKET, { kind: 'event', event: { type: 'retry' } })
    await records.settled()

    expect(filesOfLastCommit(remoteOf(root))).toEqual(['docs/features/invoices/.pipeline/01/log.jsonl'])
  })

  it('commit the line alone, with a warning, when the files of the attempt cannot be packed', async () => {
    const { root, runner, records, append, warnings } = await written()
    runner.packFiles = async () => {
      throw new Error('the workspace is gone')
    }

    await append(TICKET, result)
    await records.settled()

    expect(filesOfLastCommit(remoteOf(root))).toEqual(['docs/features/invoices/.pipeline/01/log.jsonl'])
    expect(warnings).toEqual([expect.stringContaining('the workspace is gone')])
  })

  it('open the feature’s working copy on its base branch with the start line, and publish nothing', async () => {
    const root = project()
    const runner = await localRunner(root, { session: quiet }).ready
    const records = adapterOn(root)
    const append = appendThroughRecords({ runner, records, features: 'docs/features', warn: () => {} })

    await append(new ActorId(FEATURE), { kind: 'start', name: 'default', pipeline: PipelineSchema.parse({}) })
    await records.settled()

    expect(git(worktree(root), 'branch', '--show-current')).toBe('feat/invoices')
    expect(git(remoteOf(root), 'branch', '--list', 'feat/*')).toBe('')
    expect(filesOfLastCommit(remoteOf(root))).toEqual(['docs/features/invoices/.pipeline/feature/log.jsonl'])
  })
})

describe('the Coder runner, whose working copies are on workspaces', () => {
  const request = (): StepRequest => ({
    ref: new AttemptRef(ActorId.forTicket(FEATURE, id.FIRST_TICKET), { step: id.defaultStep('implement'), attempt: 1 }),
    prompt: { params: {} },
    subagents: [],
    handoff: HandoffName.parse('implement'),
    maxSilence: 60_000,
    branch: BranchName.parse('ticket/invoices-01'),
    baseBranch: id.MAIN_BRANCH,
    handoffDir: ATTEMPT,
  })

  it('copies the handoff from the workspace to the records, pushed to the remote, and never runs git against the records branch there', async () => {
    const { root, remote, runner, workOf } = fake()
    const coder = runner()
    await coder.run(request())
    const records = adapterOn(root)
    const append = appendThroughRecords({ runner: coder, records, features: 'docs/features', warn: () => {} })

    await append(TICKET, { kind: 'result', step: id.defaultStep('implement'), attempt: 1, outcome })
    await records.settled()

    expect(filesOfLastCommit(remote).sort()).toEqual([
      `${ATTEMPT}/handoff.json`,
      'docs/features/invoices/.pipeline/01/log.jsonl',
    ])
    expect(git(remote, 'show', `${BRANCH}:${ATTEMPT}/handoff.json`)).toBe('{}')
    expect(readFileSync(join(root, 'scripts.invoices-01'), 'utf8')).not.toContain(BRANCH)
    expect(git(workOf('invoices-01'), 'branch', '-a', '--list', `*${BRANCH}*`)).toBe('')
    expect(git(workOf('invoices-01'), 'status', '--porcelain')).toBe('')
  }, 60_000)
})
