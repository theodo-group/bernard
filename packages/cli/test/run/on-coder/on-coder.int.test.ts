import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ActorId } from '@bernard/contracts/actor-id'
import { BranchName, HandoffName } from '@bernard/contracts/ids'
import { AttemptRef } from '@bernard/contracts/step/attempt-ref'
import { id } from '@bernard/testing/ids'
import { describe, expect, it } from 'vitest'
import { fake, result } from '#cli-test/helpers/fakes/coder-checkout.ts'
import { git } from '#cli-test/helpers/machine/git.ts'

const started = { actorId: new ActorId(id.FEATURE), baseBranch: id.MAIN_BRANCH }

describe.concurrent('the feature branch on Coder', () => {
  it('is named by the slug of a passed result, and its tickets start from it', async () => {
    const { runner, remoteBranches } = fake()
    const coder = runner()
    await coder.readyWorkingCopy(started)
    await coder.publishDocuments(id.FEATURE, result('plan', { slug: 'second-guess' }))
    expect(remoteBranches()).toEqual(['feat/invoices-second-guess', 'main'])

    const { outcome } = await coder.run({
      ref: new AttemptRef(ActorId.forTicket(id.FEATURE, id.FIRST_TICKET), {
        step: id.defaultStep('implement'),
        attempt: 1,
      }),
      prompt: { params: {} },
      subagents: [],
      handoff: HandoffName.parse('implement'),
      maxSilence: 60_000,
      branch: BranchName.parse('ticket/invoices-01'),
      baseBranch: BranchName.parse('feat/invoices-second-guess'),
    })
    expect(outcome.result).toBe('passed')
  }, 60_000)

  it('keeps its name across a fresh run, and gives its slug back', async () => {
    const { root, runner, remoteBranches, workOf } = fake()
    const first = runner()
    await first.readyWorkingCopy(started)
    await first.publishDocuments(id.FEATURE, result('plan', { slug: 'old-name' }))

    const fresh = runner()
    await fresh.restartFeature(id.FEATURE, id.MAIN_BRANCH)
    expect(await fresh.featureSlug(id.FEATURE)).toBe('old-name')
    await fresh.readyWorkingCopy(started)
    await fresh.publishDocuments(id.FEATURE, result('plan', { slug: 'new-name' }))
    expect(git(workOf('invoices-plan'), 'branch', '--show-current')).toBe('feat/invoices-old-name')
    expect(remoteBranches()).toEqual(['feat/invoices-old-name', 'main'])

    // A feature workspace created again adopts the named branch from the remote.
    rmSync(join(root, 'ws', 'invoices-plan'), { recursive: true })
    expect(await runner().featureSlug(id.FEATURE)).toBe('old-name')
  }, 60_000)

  it("publishes the feature's folder only, and leaves the rest of the working copy uncommitted", async () => {
    const { remote, runner, workOf } = fake()
    const coder = runner()
    await coder.readyWorkingCopy(started)
    const work = workOf('invoices-plan')
    mkdirSync(join(work, 'docs/features/invoices'), { recursive: true })
    writeFileSync(join(work, 'docs/features/invoices/plan.md'), 'the plan\n')
    writeFileSync(join(work, 'stray.txt'), 'left by the session\n')
    await coder.publishDocuments(id.FEATURE, result('plan', { slug: 'named' }))

    const published = git(remote, 'ls-tree', '-r', '--name-only', 'feat/invoices-named').split('\n')
    expect(published).toContain('docs/features/invoices/plan.md')
    expect(published).not.toContain('stray.txt')
    expect(git(work, 'status', '--porcelain')).toBe('?? stray.txt')
  }, 60_000)

  it('has no slug while it is unnamed', async () => {
    const { runner } = fake()
    expect(await runner().featureSlug(id.FEATURE)).toBeUndefined()
  }, 60_000)
})

describe.concurrent('the remote of the checkout', () => {
  it('stops the read of the feature’s slug when the remote cannot be asked, and makes no workspace', async () => {
    const { root, runner } = fake()
    git(root, 'remote', 'set-url', 'origin', join(root, 'missing.git'))

    await expect(runner().featureSlug(id.FEATURE)).rejects.toThrow(/remote's branches cannot be listed/)
    expect(existsSync(join(root, 'ws'))).toBe(false)
  })
})
