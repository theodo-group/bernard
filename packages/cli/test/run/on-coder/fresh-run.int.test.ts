import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ActorId } from '@bernard/contracts/actor-id'
import { BranchName, HandoffName, type TicketId } from '@bernard/contracts/ids'
import { AttemptRef } from '@bernard/contracts/step/attempt-ref'
import { id } from '@bernard/testing/ids'
import { describe, expect, it } from 'vitest'
import { clearRecords } from '#cli/records/records.ts'
import { fake, result } from '#cli-test/helpers/fakes/coder-checkout.ts'
import { git } from '#cli-test/helpers/machine/git.ts'

const recordsOf = (tickets: TicketId[]) => ({
  read: async () => undefined,
  tickets: async () => tickets,
  clear: async () => {},
})

describe.concurrent('a fresh run on Coder', () => {
  it('starts the feature and its tickets again from the base, with none of the earlier run’s code', async () => {
    const { root, remote, runner, remoteBranches, workOf } = fake()
    const coder = runner()
    await coder.readyWorkingCopy({ actorId: new ActorId(id.FEATURE), baseBranch: id.MAIN_BRANCH })
    const plan = workOf('invoices-plan')
    mkdirSync(join(plan, 'docs/features/invoices'), { recursive: true })
    writeFileSync(join(plan, 'docs/features/invoices/plan.md'), 'the old plan\n')
    await coder.publishDocuments(id.FEATURE, result('plan', { slug: 'named' }))
    const ticket = {
      ref: new AttemptRef(ActorId.forTicket(id.FEATURE, id.FIRST_TICKET), {
        step: id.defaultStep('implement'),
        attempt: 1,
      }),
      prompt: { params: {} },
      subagents: [],
      handoff: HandoffName.parse('implement'),
      maxSilence: 60_000,
      branch: BranchName.parse('ticket/invoices-01'),
      baseBranch: BranchName.parse('feat/invoices-named'),
    }
    await coder.run(ticket)
    const work = workOf('invoices-01')
    writeFileSync(join(work, 'leftover.ts'), 'committed by the earlier run\n')
    git(work, 'add', '-A')
    git(work, 'commit', '-qm', 'earlier work')
    git(work, 'push', '-q', 'origin', 'HEAD')
    writeFileSync(join(work, 'stray.ts'), 'left uncommitted\n')
    // The base moves on after the earlier run, as a lint fix on main did.
    const seed = join(root, 'seed')
    writeFileSync(join(seed, 'lint.json'), '{}\n')
    git(seed, 'add', '-A')
    git(seed, 'commit', '-qm', 'lint fix')
    git(seed, 'push', '-q', remote, 'main')

    const fresh = runner()
    await clearRecords(
      { records: recordsOf([id.FIRST_TICKET]), runner: fresh },
      { feature: id.FEATURE, baseBranch: id.MAIN_BRANCH, fresh: true, say: () => {} },
    )

    const main = git(remote, 'rev-parse', 'main')
    expect(remoteBranches()).toEqual(['feat/invoices-named', 'main', 'ticket/invoices-01'])
    expect(git(remote, 'rev-parse', 'feat/invoices-named')).toBe(main)
    expect(git(remote, 'rev-parse', 'ticket/invoices-01')).toBe(main)
    await fresh.run(ticket)
    expect(git(workOf('invoices-01'), 'rev-parse', 'HEAD')).toBe(main)
    expect(git(workOf('invoices-01'), 'status', '--porcelain')).toBe('')
  }, 60_000)
})
