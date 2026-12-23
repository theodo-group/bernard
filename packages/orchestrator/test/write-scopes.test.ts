import { DEFAULT_BRANCH_NAMING } from '@bernard/contracts/config/branch-naming'
import type { TicketId } from '@bernard/contracts/ids'
import type { Pipeline } from '@bernard/contracts/pipeline/pipeline'
import type { StepRunner } from '@bernard/orchestrator/ports'
import { fakeRecords, fakeRunner, fakeWorkingCopy, type Scripted } from '@bernard/testing/doubles'
import { aLinearUpstream, aPipeline } from '@bernard/testing/feature'
import { id } from '@bernard/testing/ids'
import { describe, expect, it } from 'vitest'
import { observeFeature } from '#orchestrator/record/observe.ts'
import { historyOf, oneTicket, resumed, start, startRecorded, TWO_TICKETS, ticketAt, until } from './helpers.ts'

describe('write scopes', () => {
  const scoped = (scopes: Pipeline['scopes']) => aPipeline({ upstream: aLinearUpstream('plan'), scopes })

  it('lets a step write inside its scope, and tells it the scope', async () => {
    const { runner, calls } = fakeRunner(oneTicket)
    const { workingCopy, restored } = fakeWorkingCopy({ implement: [['src/invoice.ts']] })
    const actor = start(scoped({ implement: { write: ['src/**'] } }), { ...runner, workingCopy })

    await ticketAt(actor, { ticket: id.FIRST_TICKET, path: 'human-review' })
    expect(calls.find((call) => call.ref.step === 'implement')).toMatchObject({ writeScope: ['src/**'] })
    expect(restored).toEqual([])
  })

  it('lets a step write inside the dot folders of its scope', async () => {
    const { runner } = fakeRunner(oneTicket)
    const written = [
      'demo/app/.factory/factory.config.ts',
      'fixtures/pi/.pi/skills/plan/SKILL.md',
      '.claude/settings.json',
    ]
    const { workingCopy, restored } = fakeWorkingCopy({ implement: [written] })
    const actor = start(scoped({ implement: { write: ['demo/**', 'fixtures/**', '.claude/**'] } }), {
      ...runner,
      workingCopy,
    })

    await ticketAt(actor, { ticket: id.FIRST_TICKET, path: 'human-review' })
    expect(restored).toEqual([])
  })

  it('fails a step that wrote outside its scope, and restores those files', async () => {
    const { runner, calls } = fakeRunner(oneTicket)
    const { workingCopy, restored } = fakeWorkingCopy({
      implement: [['src/invoice.ts', 'tests/non-regression/invoice.sql'], ['src/invoice.ts']],
    })
    const actor = start(scoped({ implement: { write: ['src/**'] } }), { ...runner, workingCopy })

    const humanReview = await ticketAt(actor, { ticket: id.FIRST_TICKET, path: 'human-review' })
    expect(restored).toEqual([['tests/non-regression/invoice.sql']])
    expect(historyOf(humanReview, 'implement')).toMatchObject([
      { result: 'failed', failureClass: 'out-of-scope-write' },
      { result: 'passed' },
    ])
    expect(calls.filter((call) => call.ref.step === 'implement').at(-1)?.failures).toEqual([
      {
        step: { id: 'implement', attempt: 1 },
        class: 'out-of-scope-write',
        error:
          'wrote outside its write scope (src/**), so the orchestrator restored: tests/non-regression/invoice.sql. ' +
          "The changes are kept as a patch in the step's record folder, and a human can allow them: make the change within the scope, or return blocked naming the files outside it that the ticket needs.",
      },
    ])
  })

  it('keeps the session of a step that wrote outside its scope on its result line', async () => {
    const session = { usage: { durationMs: 1200, inputTokens: 10 }, model: 'claude-opus-5-5', effort: 'high' } as const
    const records = fakeRecords()
    const { runner: inner } = fakeRunner(oneTicket)
    const runner: StepRunner = {
      ...inner,
      run: async (request, options) => ({ ...(await inner.run(request, options)), session }),
      workingCopy: fakeWorkingCopy({ implement: [['tests/non-regression/invoice.sql'], []] }).workingCopy,
    }
    const run = await startRecorded(scoped({ implement: { write: ['src/**'] } }), { runner, records })

    await ticketAt(run.machine, { ticket: id.FIRST_TICKET, path: 'human-review' })
    const lines = records.lines(id.FIRST_TICKET).filter((line) => 'step' in line && line.step === 'implement')
    expect(lines.find((line) => line.kind === 'result')).toMatchObject(session)
    expect(lines.find((line) => line.kind === 'scope')).toMatchObject({
      outcome: { failureClass: 'out-of-scope-write' },
    })
    run.machine.stop()
  })

  it('never counts the ticket record as a write outside the scope', async () => {
    const { runner, steps } = fakeRunner(oneTicket)
    const record = 'docs/features/invoices/.pipeline/01/validate-1/handoff.json'
    const { workingCopy, restored } = fakeWorkingCopy({ validate: [[record]] })
    const actor = start(scoped({ validate: { write: ['reports/**'] } }), { ...runner, workingCopy })

    await ticketAt(actor, { ticket: id.FIRST_TICKET, path: 'human-review' })
    expect(restored).toEqual([])
    expect(steps(id.FIRST_TICKET).slice(0, 3)).toEqual(['implement', 'validate', 'code-review'])
  })

  it('sends a validation that wrote outside its scope back through its failure route', async () => {
    const { runner, steps } = fakeRunner(oneTicket)
    const { workingCopy } = fakeWorkingCopy({ validate: [['src/invoice.ts']] })
    const actor = start(scoped({ validate: { write: ['reports/**'] } }), { ...runner, workingCopy })

    await ticketAt(actor, { ticket: id.FIRST_TICKET, path: 'human-review' })
    expect(steps(id.FIRST_TICKET).slice(0, 4)).toEqual(['implement', 'validate', 'implement', 'validate'])
  })

  it('restores the files a crashed run wrote outside its scope', async () => {
    const { runner } = fakeRunner({ ...oneTicket, implement: [new Error('harness crashed')] })
    const { workingCopy, restored } = fakeWorkingCopy({ implement: [['tests/non-regression/invoice.sql'], []] })
    const actor = start(scoped({ implement: { write: ['src/**'] } }), { ...runner, workingCopy })

    await ticketAt(actor, { ticket: id.FIRST_TICKET, path: 'human-review' })
    expect(restored).toEqual([['tests/non-regression/invoice.sql']])
  })

  it('does not restore what a step without a scope writes', async () => {
    const { runner, steps } = fakeRunner(oneTicket)
    const { workingCopy, restored } = fakeWorkingCopy({ validate: [['reports/x.md']] })
    const actor = start(scoped({ implement: { write: ['src/**'] } }), { ...runner, workingCopy })

    await ticketAt(actor, { ticket: id.FIRST_TICKET, path: 'human-review' })
    expect(restored).toEqual([])
    expect(steps(id.FIRST_TICKET).slice(0, 3)).toEqual(['implement', 'validate', 'code-review'])
  })

  describe('the check of the write scope', () => {
    const retry = { type: 'ticket' as const, ticket: id.FIRST_TICKET, event: { type: 'retry' as const } }
    const checked = (
      changes: string[][] | Record<string, string[][]>,
      settings: Parameters<typeof fakeWorkingCopy>[1],
    ) => {
      const { runner, attempts } = fakeRunner(oneTicket)
      const { workingCopy, restored } = fakeWorkingCopy(
        Array.isArray(changes) ? { implement: changes } : changes,
        settings,
      )
      const records = fakeRecords()
      return { runner: { ...runner, workingCopy }, attempts, restored, records }
    }
    const pipeline = scoped({ implement: { write: ['src/**'] } })
    const block = {
      type: 'ticket' as const,
      ticket: id.FIRST_TICKET,
      event: { type: 'block' as const, reason: 'by hand' },
    }

    it('tries a git call again, without running the session again', async () => {
      const { runner, attempts, records } = checked([['src/a.ts']], { changedSinceThrows: 1 })
      const run = await startRecorded(pipeline, { runner, records })

      await ticketAt(run.machine, { ticket: id.FIRST_TICKET, path: 'human-review' })
      expect(attempts(id.FIRST_TICKET, 'implement')).toEqual([1])
    })

    it('blocks the step with the git error once its tries are spent, without counting a crash', async () => {
      const { runner, attempts, records } = checked([], { changedSinceThrows: 3 })
      const run = await startRecorded(pipeline, { runner, records })

      const blocked = await ticketAt(run.machine, { ticket: id.FIRST_TICKET, path: 'implement.blocked' })
      expect(blocked.context.steps[id.defaultStep('implement')]).toMatchObject({ error: 'git failed', crashes: 0 })
      expect(attempts(id.FIRST_TICKET, 'implement')).toEqual([1])
      expect(records.lines(id.FIRST_TICKET).map((line) => line.kind)).not.toContain('crash')
      expect(records.lines(id.FIRST_TICKET)).toContainEqual(
        expect.objectContaining({ kind: 'scope', step: 'implement', error: 'git failed' }),
      )
    })

    it('counts the held session as an attempt when a fresh start leaves a step blocked on a scope check error', async () => {
      const { runner, attempts, records } = checked([['src/a.ts']], { changedSinceThrows: 3 })
      const run = await startRecorded(pipeline, { runner, records })
      await ticketAt(run.machine, { ticket: id.FIRST_TICKET, path: 'implement.blocked' })

      await run.send({ type: 'ticket', ticket: id.FIRST_TICKET, event: { type: 'fresh' } })

      const humanReview = await ticketAt(run.machine, { ticket: id.FIRST_TICKET, path: 'human-review' })
      expect(attempts(id.FIRST_TICKET, 'implement')).toEqual([1, 2])
      expect(historyOf(humanReview, 'implement')).toMatchObject([
        { attempt: 1, result: 'blocked' },
        { attempt: 2, result: 'passed' },
      ])
    })

    it('runs the check alone on a retry, and goes on with the outcome of the session', async () => {
      const { runner, attempts, records } = checked([['src/a.ts']], { changedSinceThrows: 3 })
      const run = await startRecorded(pipeline, { runner, records })
      await ticketAt(run.machine, { ticket: id.FIRST_TICKET, path: 'implement.blocked' })

      await run.send(retry)

      await ticketAt(run.machine, { ticket: id.FIRST_TICKET, path: 'human-review' })
      expect(attempts(id.FIRST_TICKET, 'implement')).toEqual([1])
    })

    it('sends a session that wrote outside its scope through the failure route after a retried check', async () => {
      const { runner, attempts, restored, records } = checked([['src/a.ts', 'README.md'], []], {
        changedSinceThrows: 3,
      })
      const run = await startRecorded(pipeline, { runner, records })
      await ticketAt(run.machine, { ticket: id.FIRST_TICKET, path: 'implement.blocked' })

      await run.send(retry)

      const humanReview = await ticketAt(run.machine, { ticket: id.FIRST_TICKET, path: 'human-review' })
      expect(restored).toEqual([['README.md']])
      expect(attempts(id.FIRST_TICKET, 'implement')).toEqual([1, 2])
      expect(historyOf(humanReview, 'implement')).toMatchObject([
        { attempt: 1, result: 'failed', failureClass: 'out-of-scope-write' },
        { attempt: 2, result: 'passed' },
      ])
    })

    it('sends a retried check that finds a write outside the scope through the onFail of its step', async () => {
      const { runner, attempts, restored, records } = checked(
        { validate: [['src/invoice.ts']] },
        { changedSinceThrows: 3 },
      )
      const run = await startRecorded(scoped({ validate: { write: ['reports/**'] } }), { runner, records })
      await ticketAt(run.machine, { ticket: id.FIRST_TICKET, path: 'validate.blocked' })

      await run.send(retry)

      await ticketAt(run.machine, { ticket: id.FIRST_TICKET, path: 'human-review' })
      expect(attempts(id.FIRST_TICKET, 'implement')).toEqual([1, 2])
      expect(attempts(id.FIRST_TICKET, 'validate')).toEqual([1, 2])
      expect(restored).toEqual([['src/invoice.ts']])
    })

    it('runs the step again on a retry once the checkpoint is gone, and keeps the abandoned attempt', async () => {
      const { runner, attempts, records } = checked([], { changedSinceThrows: 3, holdsCheckpoint: false })
      const run = await startRecorded(pipeline, { runner, records })
      await ticketAt(run.machine, { ticket: id.FIRST_TICKET, path: 'implement.blocked' })

      await run.send(retry)

      const humanReview = await ticketAt(run.machine, { ticket: id.FIRST_TICKET, path: 'human-review' })
      expect(attempts(id.FIRST_TICKET, 'implement')).toEqual([1, 2])
      expect(historyOf(humanReview, 'implement')).toMatchObject([
        { attempt: 1, result: 'blocked' },
        { attempt: 2, result: 'passed' },
      ])
    })

    it('checks a held session before a retry after a block runs the step again', async () => {
      const { runner, attempts, restored, records } = checked([['src/a.ts', 'package.json'], []], {
        changedSinceThrows: 3,
      })
      const run = await startRecorded(pipeline, { runner, records })
      await ticketAt(run.machine, { ticket: id.FIRST_TICKET, path: 'implement.blocked' })
      await run.send(block)
      await ticketAt(run.machine, { ticket: id.FIRST_TICKET, path: 'BLOCK' })

      await run.send(retry)

      await ticketAt(run.machine, { ticket: id.FIRST_TICKET, path: 'human-review' })
      expect(restored).toEqual([['package.json']])
      expect(attempts(id.FIRST_TICKET, 'implement')).toEqual([1, 2])
    })

    it('takes no retry from another step while the session of the step is held, and runs the check on a plain retry', async () => {
      const { runner, attempts, restored, records } = checked([['src/a.ts', 'package.json'], []], {
        changedSinceThrows: 3,
      })
      const run = await startRecorded(pipeline, { runner, records })
      await ticketAt(run.machine, { ticket: id.FIRST_TICKET, path: 'implement.blocked' })
      const from = {
        type: 'ticket' as const,
        ticket: id.FIRST_TICKET,
        event: { type: 'retry' as const, from: id.defaultStep('validate') },
      }

      await run.send(from)
      await ticketAt(run.machine, { ticket: id.FIRST_TICKET, path: 'implement.blocked' })
      await run.send(block)
      await ticketAt(run.machine, { ticket: id.FIRST_TICKET, path: 'BLOCK' })
      await run.send(from)
      await ticketAt(run.machine, { ticket: id.FIRST_TICKET, path: 'BLOCK' })
      expect(attempts(id.FIRST_TICKET, 'validate')).toEqual([])

      await run.send(retry)
      await ticketAt(run.machine, { ticket: id.FIRST_TICKET, path: 'human-review' })
      expect(restored).toEqual([['package.json']])
    })

    it('offers in the status view a retry from the parked step only while its session is held', async () => {
      const { runner, records } = checked([['src/a.ts']], { changedSinceThrows: 3 })
      const run = await startRecorded(pipeline, { runner, records })
      await ticketAt(run.machine, { ticket: id.FIRST_TICKET, path: 'implement.blocked' })

      const view = await observeFeature({
        feature: id.FEATURE,
        naming: DEFAULT_BRANCH_NAMING,
        records: records.records(),
      })

      expect(view.tickets.find(({ ticket }) => ticket === id.FIRST_TICKET)).toMatchObject({
        state: 'waiting',
        step: 'implement',
        on: 'retry',
        graph: 'ticket',
        retrySteps: ['implement'],
      })
      run.machine.stop()
    })

    describe('a block while the check runs', () => {
      const hanging = () => {
        const { runner, restored, records } = checked([['src/a.ts', 'package.json'], []], {})
        const { workingCopy } = runner
        let hang = true
        const slow = {
          ...workingCopy,
          changedSince: (...args: Parameters<typeof workingCopy.changedSince>) =>
            hang ? new Promise<string[]>(() => {}) : workingCopy.changedSince(...args),
        }
        return { runner: { ...runner, workingCopy: slow }, restored, records, release: () => (hang = false) }
      }

      it('parks the ticket and writes no scope line, and a retry checks the session again', async () => {
        const { runner, restored, records, release } = hanging()
        const run = await startRecorded(pipeline, { runner, records })
        await until(() => records.lines(id.FIRST_TICKET).some((line) => line.kind === 'result'))

        await run.send(block)

        const parked = await ticketAt(run.machine, { ticket: id.FIRST_TICKET, path: 'BLOCK' })
        expect(parked.context.blocked).toEqual({ step: 'implement', reason: 'by hand' })
        expect(records.lines(id.FIRST_TICKET).map((line) => line.kind)).toEqual(['result', 'event'])
        release()
        await run.send(retry)
        await ticketAt(run.machine, { ticket: id.FIRST_TICKET, path: 'human-review' })
        expect(restored).toEqual([['package.json']])
      })

      it('replays cleanly from the records it left', async () => {
        const { runner, records } = hanging()
        const run = await startRecorded(pipeline, { runner, records })
        await until(() => records.lines(id.FIRST_TICKET).some((line) => line.kind === 'result'))
        await run.send(block)
        await ticketAt(run.machine, { ticket: id.FIRST_TICKET, path: 'BLOCK' })

        const again = resumed(checked([], {}).runner, { records })

        await ticketAt(again.machine, { ticket: id.FIRST_TICKET, path: 'BLOCK' })
        expect(again.divergence()).toBeUndefined()
      })
    })

    it('refuses a block while the scope line is being recorded', async () => {
      let commit: (() => void) | undefined
      const records = fakeRecords(async (actorId, line) => {
        if (actorId.ticket === id.FIRST_TICKET && line.kind === 'scope') {
          await new Promise<void>((resolve) => {
            commit = resolve
          })
        }
      })
      const { runner } = checked([['src/a.ts']], {})
      const run = await startRecorded(pipeline, { runner, records })
      await until(() => commit !== undefined)

      await expect(run.send(block)).rejects.toThrow('takes no block now')

      commit?.()
      await ticketAt(run.machine, { ticket: id.FIRST_TICKET, path: 'human-review' })
    })

    it('does not check a step that has no write scope', async () => {
      const { runner, records } = checked([], { changedSinceThrows: 3 })
      const run = await startRecorded(scoped({ validate: { write: ['reports/**'] } }), { runner, records })

      await ticketAt(run.machine, { ticket: id.FIRST_TICKET, path: 'validate.blocked' })
      const lines = records.lines(id.FIRST_TICKET)
      expect(lines.filter((line) => line.kind === 'scope').map((line) => line.step)).toEqual(['validate'])
      expect(lines.find((line) => line.kind === 'result' && line.step === 'implement')).not.toHaveProperty('scopeCheck')
    })
  })

  it('saves the patch of what it restores, and lists the restored paths on the outcome', async () => {
    const { runner, calls } = fakeRunner({ ...oneTicket, implement: [{}, 'hang'] })
    const {
      workingCopy,
      saved,
      calls: copyCalls,
    } = fakeWorkingCopy({
      implement: [['src/invoice.ts', 'tests/non-regression/invoice.sql'], ['src/invoice.ts']],
    })
    const actor = start(scoped({ implement: { write: ['src/**'] } }), { ...runner, workingCopy })

    await until(() => calls.filter((call) => call.ref.step === 'implement').length === 2)
    const running = await ticketAt(actor, { ticket: id.FIRST_TICKET, path: 'implement.running' })
    expect(saved).toHaveLength(1)
    expect(saved[0]?.paths).toEqual(['tests/non-regression/invoice.sql'])
    expect(copyCalls).toEqual([
      ['saveOutside', ['tests/non-regression/invoice.sql']],
      ['restore', ['tests/non-regression/invoice.sql']],
    ])
    expect(running.context.steps[id.defaultStep('implement')]?.last).toMatchObject({
      failureClass: 'out-of-scope-write',
      restored: ['tests/non-regression/invoice.sql'],
    })
  })

  it('names the paths the patch does not hold in the error it forwards', async () => {
    const { runner, calls } = fakeRunner({ ...oneTicket, implement: [{}, 'hang'] })
    const { workingCopy } = fakeWorkingCopy(
      { implement: [['src/invoice.ts', 'logo.png'], ['src/invoice.ts']] },
      { notKept: ['logo.png'] },
    )
    const actor = start(scoped({ implement: { write: ['src/**'] } }), { ...runner, workingCopy })

    await until(() => calls.filter((call) => call.ref.step === 'implement').length === 2)
    const running = await ticketAt(actor, { ticket: id.FIRST_TICKET, path: 'implement.running' })
    expect(running.context.steps[id.defaultStep('implement')]?.last).toMatchObject({
      failureClass: 'out-of-scope-write',
    })
    expect(JSON.stringify(running.context.steps[id.defaultStep('implement')]?.last)).toContain(
      'except logo.png (binary)',
    )
  })

  it('spells out in the error it forwards the line break of a file name', async () => {
    const { runner, calls } = fakeRunner({ ...oneTicket, implement: [{}, 'hang'] })
    const { workingCopy } = fakeWorkingCopy({ implement: [['a\nb.png'], []] }, { notKept: ['a\nb.png'] })
    const actor = start(scoped({ implement: { write: ['src/**'] } }), { ...runner, workingCopy })

    await until(() => calls.filter((call) => call.ref.step === 'implement').length === 2)
    const running = await ticketAt(actor, { ticket: id.FIRST_TICKET, path: 'implement.running' })
    const last = running.context.steps[id.defaultStep('implement')]?.last
    expect(last?.restored).toEqual(['a\nb.png'])
    expect(last?.error).toContain('restored: a\\u000ab.png.')
    expect(last?.error).toContain('except a\\u000ab.png (binary)')
    expect(last?.error).not.toContain('\n')
  })

  it('saves the patch of what a crashed run wrote outside its scope', async () => {
    const { runner } = fakeRunner({ ...oneTicket, implement: [new Error('harness crashed')] })
    const { workingCopy, saved } = fakeWorkingCopy({ implement: [['tests/non-regression/invoice.sql'], []] })
    const actor = start(scoped({ implement: { write: ['src/**'] } }), { ...runner, workingCopy })

    await ticketAt(actor, { ticket: id.FIRST_TICKET, path: 'human-review' })
    expect(saved.map((entry) => entry.paths)).toEqual([['tests/non-regression/invoice.sql']])
  })

  it('restores what a step wrote outside its scope even when saving the patch fails', async () => {
    const { runner } = fakeRunner({ ...oneTicket, implement: [{}] })
    const { workingCopy, restored } = fakeWorkingCopy({ implement: [['tests/non-regression/invoice.sql']] })
    const failing = {
      ...workingCopy,
      saveOutside: async () => {
        throw new Error('disk full')
      },
    }
    const actor = start(scoped({ implement: { write: ['src/**'] } }), { ...runner, workingCopy: failing })

    await until(() => restored.length === 1)
    expect(restored).toEqual([['tests/non-regression/invoice.sql']])
    actor.stop()
  })

  describe('an allowance', () => {
    const parked = async (script: Record<string, Scripted[]>, changes: Record<string, string[][]>) => {
      const { runner, calls } = fakeRunner({ ...oneTicket, ...script })
      const { workingCopy } = fakeWorkingCopy(changes)
      const pipeline = aPipeline({
        upstream: aLinearUpstream('plan'),
        maxCrashes: 0,
        scopes: { implement: { write: ['src/**'] }, 'apply-review': { write: ['src/**'] } },
      })
      const actor = start(pipeline, { ...runner, workingCopy })
      await ticketAt(actor, { ticket: id.FIRST_TICKET, path: 'implement.failed' })
      return { actor, calls }
    }
    const allow = (
      actor: ReturnType<typeof start>,
      { paths, ticket = id.FIRST_TICKET }: { paths: string[]; ticket?: TicketId },
    ) => actor.send({ type: 'ticket', ticket, event: { type: 'allow', paths, by: 'Ada' } })

    it('widens the scope of the step it retries, and of every scoped step of the ticket', async () => {
      const { actor, calls } = await parked(
        { implement: [new Error('died')], 'code-review': [{ result: 'failed' }] },
        { implement: [['.github/x.yml'], ['.github/x.yml']] },
      )
      allow(actor, { paths: ['.github/x.yml'] })
      await ticketAt(actor, { ticket: id.FIRST_TICKET, path: 'human-review' })
      const scopeOf = (step: string) => calls.filter((call) => call.ref.step === step).at(-1)?.writeScope
      expect(scopeOf('implement')).toEqual(['src/**', '.github/x.yml'])
      expect(scopeOf('apply-review')).toEqual(['src/**', '.github/x.yml'])
    })

    it('leaves the scope of another ticket, and a step without a scope, as they are', async () => {
      const { runner, calls } = fakeRunner({ ...TWO_TICKETS, '01:implement': [new Error('died')] })
      const { workingCopy, restored } = fakeWorkingCopy({
        '01:implement': [['.github/x.yml'], ['.github/x.yml']],
        '02:implement': [['.github/x.yml'], []],
      })
      const pipeline = aPipeline({
        upstream: aLinearUpstream('plan'),
        maxCrashes: 0,
        scopes: { implement: { write: ['src/**'] } },
      })
      const actor = start(pipeline, { ...runner, workingCopy })
      await ticketAt(actor, { ticket: id.FIRST_TICKET, path: 'implement.failed' })
      actor.send({
        type: 'ticket',
        ticket: id.FIRST_TICKET,
        event: { type: 'allow', paths: ['.github/x.yml'], by: 'Ada' },
      })
      await ticketAt(actor, { ticket: id.FIRST_TICKET, path: 'human-review' })
      actor.send({ type: 'ticket', ticket: id.FIRST_TICKET, event: { type: 'gate.approved' } })
      await ticketAt(actor, { ticket: id.SECOND_TICKET, path: 'human-review' })

      expect(restored).toEqual([['.github/x.yml'], ['.github/x.yml']])
      expect(calls.find((call) => call.ref.step === 'validate')).not.toHaveProperty('writeScope')
      expect(
        calls.find((call) => call.ref.actorId.ticket === id.SECOND_TICKET && call.ref.step === 'implement')?.writeScope,
      ).toEqual(['src/**'])
    })
  })
})
