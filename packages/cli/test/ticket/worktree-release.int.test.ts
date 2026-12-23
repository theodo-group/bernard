import { existsSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ActorId } from '@bernard/contracts/actor-id'
import { id } from '@bernard/testing/ids'
import { describe, expect, it } from 'vitest'
import { clearRecords } from '#cli/records/records.ts'
import { git } from '#cli-test/helpers/machine/git.ts'
import { began, localRunner, project, remoteOf, step, worktree } from '#cli-test/helpers/projects/local-project.ts'

/** Commits something in the ticket's worktree and pushes it, as a step's work would be: returns its commit. */
function pushCommit(where: string, work: string): string {
  git(where, 'commit', '-q', '--allow-empty', '-m', work)
  git(where, 'push', '-q', '-u', 'origin', 'HEAD')
  return git(where, 'rev-parse', 'HEAD')
}

describe.concurrent('the release and reset of a worktree', { timeout: 60_000 }, () => {
  it('keeps a done ticket’s worktree that holds uncommitted work', async () => {
    const root = project()
    const { ready, events } = localRunner(root)
    const runner = await ready
    await runner.run(step())

    await expect(runner.release(ActorId.forTicket(id.FEATURE, id.FIRST_TICKET))).rejects.toThrow(/the worktree stays/)

    expect(existsSync(join(worktree(root, id.FIRST_TICKET), 'implement.where'))).toBe(true)
    expect(events.filter((event) => event.type === 'environment').at(-1)).toMatchObject({
      type: 'environment',
      action: 'stop',
      error: expect.stringMatching(/stays/),
    })
  })

  it('releases a delivered feature’s worktree and keeps its branch', async () => {
    const root = project()
    const { ready, events } = localRunner(root)
    const runner = await ready
    await began(runner, { actorId: new ActorId(id.FEATURE) })

    await runner.releaseFeature(id.FEATURE, { archived: false, pushed: true })
    await runner.releaseFeature(id.FEATURE, { archived: false, pushed: true })

    expect(existsSync(worktree(root))).toBe(false)
    expect(git(root, 'branch', '--list', 'feat/invoices')).toContain('feat/invoices')
    expect(events.filter((event) => event.type === 'environment' && event.action === 'stop')).toHaveLength(1)
  })

  it('keeps the worktrees of a feature over undone as they are when it parks them', async () => {
    const root = project()
    const { ready, events } = localRunner(root)
    const runner = await ready
    await began(runner, { actorId: new ActorId(id.FEATURE) })
    await began(runner, { actorId: ActorId.forTicket(id.FEATURE, id.FIRST_TICKET) })
    writeFileSync(join(worktree(root), 'draft.md'), 'left by a step\n')
    const seen = events.length

    await runner.parkFeature(id.FEATURE, { archived: false })

    expect(existsSync(join(worktree(root), 'draft.md'))).toBe(true)
    expect(existsSync(worktree(root, id.FIRST_TICKET))).toBe(true)
    expect(events.slice(seen).filter((event) => event.type === 'environment' || event.type === 'warning')).toEqual([])
  })

  it('brings a released ticket’s worktree back on its branch', async () => {
    const root = project()
    const runner = await localRunner(root).ready
    await began(runner, { actorId: ActorId.forTicket(id.FEATURE, id.FIRST_TICKET) })
    git(worktree(root, id.FIRST_TICKET), 'commit', '-q', '--allow-empty', '-m', 'work')
    const head = git(root, 'rev-parse', 'ticket/invoices-01')
    await runner.release(ActorId.forTicket(id.FEATURE, id.FIRST_TICKET))

    await runner.run(step())

    expect(git(worktree(root, id.FIRST_TICKET), 'rev-parse', 'HEAD')).toBe(head)
  })

  it('discards a ticket for a fresh run, uncommitted work included, so that it starts again from the base branch', async () => {
    const root = project()
    const { ready, events } = localRunner(root, { worktree: { setup: 'mkdir -p tmp && touch tmp/setup.done' } })
    const runner = await ready
    await began(runner, { actorId: ActorId.forTicket(id.FEATURE, id.FIRST_TICKET) })
    await began(runner, { actorId: ActorId.forTicket(id.FEATURE, id.SECOND_TICKET) })
    await runner.release(ActorId.forTicket(id.FEATURE, id.SECOND_TICKET))
    // The uncommitted work of ticket 01: a modified file, and an untracked one.
    writeFileSync(join(worktree(root, id.FIRST_TICKET), 'README.md'), 'changed\n')
    writeFileSync(join(worktree(root, id.FIRST_TICKET), 'wip.txt'), 'wip\n')

    await runner.discard(ActorId.forTicket(id.FEATURE, id.FIRST_TICKET), id.MAIN_BRANCH)
    await runner.discard(ActorId.forTicket(id.FEATURE, id.SECOND_TICKET), id.MAIN_BRANCH)

    expect(existsSync(worktree(root, id.FIRST_TICKET))).toBe(false)
    expect(git(root, 'branch', '--list', 'ticket/*')).toBe('')
    // A released ticket is discarded without its worktree coming back first.
    const created = events.filter((event) => event.type === 'environment' && event.action === 'create')
    expect(created.map((event) => 'where' in event && event.where)).toEqual(['invoices-01', 'invoices-02', 'invoices'])

    await runner.run(step())
    expect(git(worktree(root, id.FIRST_TICKET), 'rev-parse', 'HEAD')).toBe(git(root, 'rev-parse', 'main'))
  })

  it('discards, for a fresh run, a released ticket the feature’s record does not list', async () => {
    const root = project()
    const runner = await localRunner(root).ready
    const actorId = ActorId.forTicket(id.FEATURE, id.FIRST_TICKET)
    await began(runner, { actorId: new ActorId(id.FEATURE) })
    await began(runner, { actorId })
    await runner.release(actorId)
    const records = {
      read: async () => undefined,
      tickets: async () => [id.FIRST_TICKET],
      clear: async () => {},
    }

    await clearRecords(
      { records, runner },
      { feature: id.FEATURE, baseBranch: id.MAIN_BRANCH, fresh: true, say: () => {} },
    )

    expect(git(root, 'branch', '--list', 'ticket/*')).toBe('')
  })

  it('replaces the branch a ticket pushed, once a fresh run starts it again', async () => {
    const root = project()
    const runner = await localRunner(root).ready
    const actorId = ActorId.forTicket(id.FEATURE, id.FIRST_TICKET)
    await began(runner, { actorId })
    const pushed = pushCommit(worktree(root, id.FIRST_TICKET), 'work of the earlier run')

    await runner.discard(ActorId.forTicket(id.FEATURE, id.FIRST_TICKET), id.MAIN_BRANCH)

    // The remote branch is reset to the base, so the pull request open on it stays.
    expect(git(remoteOf(root), 'rev-parse', 'ticket/invoices-01')).toBe(git(root, 'rev-parse', 'main'))
    await runner.run(step())
    await began(runner, { actorId })
    pushCommit(worktree(root, id.FIRST_TICKET), 'work of the fresh run')
    expect(git(remoteOf(root), 'rev-parse', 'ticket/invoices-01')).toBe(git(root, 'rev-parse', 'ticket/invoices-01'))
    expect(git(remoteOf(root), 'rev-list', 'ticket/invoices-01').split('\n')).not.toContain(pushed)
  })
})
