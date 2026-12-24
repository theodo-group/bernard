import { ActorId } from '@bernard/contracts/actor-id'
import { AttemptRef } from '@bernard/contracts/attempt-ref'
import { HandoffName } from '@bernard/contracts/ids'
import { fakeRunner, fakeWorkingCopy } from '@bernard/testing/doubles'
import { aPipeline } from '@bernard/testing/feature'
import { id } from '@bernard/testing/ids'
import { anOutcome } from '@bernard/testing/step'
import { describe, expect, it } from 'vitest'
import { createActor, toPromise } from 'xstate'
import { OUT_OF_SCOPE_WRITE } from '#orchestrator/session/write-scope.ts'
import type { AgentRequest } from '#orchestrator/step/step.ts'
import { stepImplementations } from './implementations.ts'

const implement = id.defaultStep('implement')

describe('running a step', () => {
  const request = (override: Partial<AgentRequest> = {}): AgentRequest => ({
    ref: new AttemptRef(new ActorId(id.FEATURE), { step: implement, attempt: 1 }),
    prompt: { params: {} },
    subagents: [],
    handoff: HandoffName.parse('implement'),
    maxSilence: 60_000,
    branch: id.MAIN_BRANCH,
    baseBranch: id.MAIN_BRANCH,
    ...override,
  })
  const run = (
    pipeline: ReturnType<typeof aPipeline>,
    { scripted, changes }: { scripted: Parameters<typeof fakeRunner>[0]; changes: string[][] },
  ) => {
    const { runner } = fakeRunner(scripted)
    const { workingCopy, restored, saved } = fakeWorkingCopy({ implement: changes })
    const { actors } = stepImplementations(pipeline, { runner: { ...runner, workingCopy } })
    const input = request({ writeScope: ['src/**'] })
    const outcome = toPromise(createActor(actors.runStep, { input }).start()).then((session) => {
      const { scopeCheck, ...settled } = session
      return toPromise(
        createActor(actors.checkScope, {
          input: { request: input, session: { outcome: settled, checkpoint: scopeCheck?.checkpoint ?? 'start' } },
        }).start(),
      )
    })
    return { outcome, restored, saved }
  }
  const scoped = aPipeline({ scopes: { implement: { write: ['src/**'] } } })

  it('fails the step with the out-of-scope-write class, and restores what was written outside', async () => {
    const { outcome, restored } = run(scoped, { scripted: {}, changes: [['src/a.ts', 'README.md']] })

    expect(await outcome).toMatchObject({ result: 'failed', failureClass: OUT_OF_SCOPE_WRITE })
    expect(restored).toEqual([['README.md']])
  })

  it('leaves the record and the files inside the scope alone', async () => {
    const { outcome, restored } = run(scoped, {
      scripted: {},
      changes: [['src/a.ts', 'docs/features/x/.pipeline/01/implement-1/handoff.json']],
    })

    expect(await outcome).toMatchObject({ result: 'passed' })
    expect(restored).toEqual([])
  })

  it('keeps a blocked outcome blocked, restores what it wrote outside the scope and names it after its own error', async () => {
    const { outcome, restored, saved } = run(scoped, {
      scripted: { implement: [{ result: 'blocked', error: 'needs README.md' }] },
      changes: [['README.md']],
    })

    expect(await outcome).toMatchObject({
      result: 'blocked',
      error: 'needs README.md the orchestrator restored, outside the write scope (src/**): README.md',
      restored: ['README.md'],
    })
    expect(restored).toEqual([['README.md']])
    expect(saved).toEqual([{ paths: ['README.md'] }])
  })

  it('names a blocked outcome with no error of its own by what the orchestrator restored alone', async () => {
    const { outcome } = run(scoped, { scripted: { implement: [{ result: 'blocked' }] }, changes: [['README.md']] })

    expect(await outcome).toMatchObject({
      result: 'blocked',
      error: 'the orchestrator restored, outside the write scope (src/**): README.md',
    })
  })

  it('rejects with the error of the runner and the one of the restore, when both fail', async () => {
    const { runner } = fakeRunner({ implement: [new Error('harness crashed')] })
    const workingCopy = {
      ...fakeWorkingCopy({ implement: [['README.md']] }).workingCopy,
      restore: async () => {
        throw new Error('git restore failed')
      },
    }
    const { actors } = stepImplementations(scoped, { runner: { ...runner, workingCopy } })
    const actor = createActor(actors.runStep, { input: request({ writeScope: ['src/**'] }) })

    await expect(toPromise(actor.start())).rejects.toThrow(
      'harness crashed; restoring the working copy failed too: git restore failed',
    )
  })

  it('does not try a git call again once the run is aborted', async () => {
    const { runner } = fakeRunner()
    let calls = 0
    const workingCopy = {
      ...fakeWorkingCopy({}).workingCopy,
      changedSince: async () => {
        calls += 1
        actor.stop()
        throw new Error('git failed')
      },
    }
    const { actors } = stepImplementations(scoped, { runner: { ...runner, workingCopy } })
    const input = request({ writeScope: ['src/**'] })
    const actor = createActor(actors.checkScope, {
      input: { request: input, session: { outcome: anOutcome(), checkpoint: 'start' } },
    })

    actor.start()
    await new Promise((resolve) => setTimeout(resolve, 20))

    expect(calls).toBe(1)
  })

  it('leaves the outcome of a step without a write scope final, with no check pending', async () => {
    const { runner } = fakeRunner()
    const { workingCopy } = fakeWorkingCopy({})
    const { actors } = stepImplementations(scoped, { runner: { ...runner, workingCopy } })

    const session = await toPromise(createActor(actors.runStep, { input: request() }).start())

    expect(session).not.toHaveProperty('scopeCheck')
  })

  it('refuses a pipeline with write scopes when the runner cannot restore the working copy', () => {
    expect(() => stepImplementations(scoped, { runner: fakeRunner().runner })).toThrow(/write scopes/)
  })
})
