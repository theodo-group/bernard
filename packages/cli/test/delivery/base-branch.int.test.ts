import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ActorId } from '@bernard/contracts/actor-id'
import { BranchName, FeatureName, StepId } from '@bernard/contracts/ids'
import type { RecordLine } from '@bernard/orchestrator/record/layout'
import { id } from '@bernard/testing/ids'
import { anAttemptRef } from '@bernard/testing/step'
import { describe, expect, it } from 'vitest'
import { git } from '#cli-test/helpers/machine/git.ts'
import {
  began,
  featureStep,
  localRunner,
  otherCheckout,
  project,
  remoteOf,
  worktree,
} from '#cli-test/helpers/projects/local-project.ts'

const planned: RecordLine = {
  kind: 'result',
  step: id.defaultStep('plan'),
  attempt: 1,
  outcome: { result: 'passed', decisions: [] },
}

describe.concurrent('the base branch of a feature', { timeout: 60_000 }, () => {
  it('base branch: makes the feature’s branch from the one its request names, which only that branch’s commit is in', async () => {
    const root = project()
    git(root, 'switch', '-q', '-c', 'develop')
    writeFileSync(join(root, 'develop-only.txt'), 'only here\n')
    git(root, 'add', '-A')
    git(root, 'commit', '-q', '-m', 'only on develop')
    git(root, 'switch', '-q', 'main')
    const runner = await localRunner(root).ready

    await runner.run(featureStep({ baseBranch: BranchName.parse('develop') }))

    expect(git(worktree(root), 'branch', '--show-current')).toBe('feat/invoices')
    expect(readFileSync(join(worktree(root), 'develop-only.txt'), 'utf8')).toBe('only here\n')
    expect(git(worktree(root), 'rev-parse', 'HEAD')).toBe(git(root, 'rev-parse', 'develop'))
  })

  it('base branch: starts the feature, and restarts it, from the remote’s base when that is ahead of the local one', async () => {
    const root = project()
    git(root, 'switch', '-q', '-c', 'develop')
    git(root, 'push', '-q', 'origin', 'develop')
    git(root, 'switch', '-q', 'main')
    const other = otherCheckout(root)
    git(other, 'switch', '-q', 'develop')
    writeFileSync(join(other, 'ahead.txt'), 'ahead\n')
    git(other, 'add', '-A')
    git(other, 'commit', '-q', '-m', 'ahead on the remote')
    git(other, 'push', '-q', 'origin', 'develop')
    const runner = await localRunner(root).ready

    await runner.run(featureStep({ baseBranch: BranchName.parse('develop') }))
    const ahead = git(remoteOf(root), 'rev-parse', 'develop')
    expect(git(worktree(root), 'rev-parse', 'HEAD')).toBe(ahead)
    expect(git(root, 'rev-parse', 'develop')).not.toBe(ahead)

    await runner.restartFeature(id.FEATURE, BranchName.parse('develop'))
    expect(git(worktree(root), 'rev-parse', 'HEAD')).toBe(ahead)
  })

  it('base branch: fails the feature whose base the checkout has no branch of, in its step and not in prepare', async () => {
    const root = project()
    const runner = await localRunner(root).ready

    await expect(runner.run(featureStep({ baseBranch: BranchName.parse('develop') }))).rejects.toThrow(
      /feature invoices starts from develop, which .* has no branch of/,
    )
    await runner.run(
      featureStep({
        ref: anAttemptRef({ actorId: new ActorId(FeatureName.parse('payments')), step: StepId.parse('plan') }),
        branch: BranchName.parse('feat/payments'),
      }),
    )
    expect(existsSync(worktree(root))).toBe(false)
  })

  it('base branch: names no slug, and makes no worktree, for a feature that has no branch and names no base', async () => {
    const root = project()
    const runner = await localRunner(root).ready

    expect(await runner.featureSlug(id.FEATURE)).toBeUndefined()
    expect(existsSync(worktree(root))).toBe(false)
  })

  it('never pushes the documents from a branch that is not the feature’s or one of its tickets’', async () => {
    const root = project()
    const runner = await localRunner(root).ready
    await began(runner, { actorId: new ActorId(id.FEATURE) })
    git(worktree(root), 'switch', '-q', '-c', 'develop')

    await expect(runner.publishDocuments(id.FEATURE, planned)).rejects.toThrow(
      /only the feature branch or one of its tickets is pushed/,
    )
  })

  describe.each([
    ['a local develop', false],
    ['a develop only the remote has', true],
  ])('base branch: restarts and discards from %s', (_title, remoteOnly) => {
    it('resets the feature and the ticket to the base’s head, not to main', async () => {
      const root = project()
      git(root, 'switch', '-q', '-c', 'develop')
      writeFileSync(join(root, 'develop-only.txt'), 'only here\n')
      git(root, 'add', '-A')
      git(root, 'commit', '-q', '-m', 'only on develop')
      if (remoteOnly) {
        git(root, 'push', '-q', 'origin', 'develop')
      }
      git(root, 'switch', '-q', 'main')
      if (remoteOnly) {
        git(root, 'branch', '-q', '-D', 'develop')
      }
      const runner = await localRunner(root).ready
      await began(runner, { actorId: new ActorId(id.FEATURE), baseBranch: BranchName.parse('develop') })
      await began(runner, {
        actorId: ActorId.forTicket(id.FEATURE, id.FIRST_TICKET),
        baseBranch: BranchName.parse('develop'),
      })
      const head = git(root, 'rev-parse', remoteOnly ? 'origin/develop' : 'develop')
      git(worktree(root), 'commit', '-q', '--allow-empty', '-m', 'work')
      git(worktree(root, id.FIRST_TICKET), 'commit', '-q', '--allow-empty', '-m', 'work')
      git(worktree(root, id.FIRST_TICKET), 'push', '-q', '-u', 'origin', 'HEAD')

      await runner.restartFeature(id.FEATURE, BranchName.parse('develop'))
      await runner.discard(ActorId.forTicket(id.FEATURE, id.FIRST_TICKET), BranchName.parse('develop'))

      expect(git(root, 'rev-parse', 'feat/invoices')).toBe(head)
      expect(git(remoteOf(root), 'rev-parse', 'ticket/invoices-01')).toBe(head)
    })
  })

  it('refuses a ticket with no branch and no base branch to start it from', async () => {
    const root = project()
    const runner = await localRunner(root).ready

    await expect(runner.readyWorkingCopy({ actorId: ActorId.forTicket(id.FEATURE, id.FIRST_TICKET) })).rejects.toThrow(
      /ticket 01 of feature invoices has no branch and no base branch/,
    )
    expect(git(root, 'branch', '--list', 'ticket/invoices-01')).toBe('')
  })
})
