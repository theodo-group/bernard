import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createGithubForge } from '#cli/adapters/github/forge.ts'
import { calls, writeScenario } from '#cli-test/helpers/fakes/forges.ts'
import { type DriveOptions, drive, type Fixture, setUp } from './suite.ts'

/** The git half of the commands, the same on every forge: run on GitHub's. */
describe('bernard merge, pull and ready-for-review, their git', { timeout: 20_000 }, () => {
  let fixture: Fixture
  const run = (options: DriveOptions = {}) =>
    drive(fixture, { forge: (env, cwd) => createGithubForge({ cwd, env }), ...options })
  const review = (options: DriveOptions = {}) => run({ command: 'ready-for-review', ...options })
  const forgeCalls = () => calls(fixture.state)
  const pushes = () => {
    const log = join(fixture.state, 'git.log')
    return existsSync(log) ? readFileSync(log, 'utf8').split('\n').filter(Boolean) : []
  }
  const tip = (branch: string) => fixture.remote('rev-parse', branch).trim()
  const head = () => fixture.git(fixture.work, 'rev-parse', 'HEAD').trim()

  beforeEach(() => {
    fixture = setUp('gh')
    fixture.describeHandoff({ description: { kind: 'ticket', title: 'A title', body: 'The body' } })
    writeScenario(fixture.state, { reads: [[{ state: 'SUCCESS', name: 'build' }]] })
  })
  afterEach(() => rmSync(fixture.root, { recursive: true, force: true }))

  describe('beside the worktree of another ticket, which holds the lock of the refs of origin', () => {
    const lock = (branch: string) => {
      fixture.git(fixture.work, 'update-ref', `refs/remotes/origin/${branch}`, 'HEAD~1')
      writeFileSync(join(fixture.work, `.git/refs/remotes/origin/${branch}.lock`), '')
    }

    it.each(['merge', 'ready-for-review'] as const)('%s merges the base as it is on origin', async (command) => {
      fixture.pushBase('c.txt', 'base moved\n')
      lock('feat/base')
      const driven = await run({ command })
      expect(driven.code).toBe(0)
      expect(fixture.remote('show', 'ticket/01:c.txt')).toBe('base moved\n')
      expect(fixture.git(fixture.work, 'log', '-1', '--format=%s').trim()).toBe(
        "Merge remote-tracking branch 'origin/feat/base' into ticket/01",
      )
    })

    it('pull merges the branch as it is on origin', async () => {
      fixture.git(fixture.work, 'push', '-q', 'origin', 'HEAD:refs/heads/ticket/01')
      const other = join(fixture.root, 'other')
      fixture.git(fixture.root, 'clone', '-q', '-b', 'ticket/01', join(fixture.root, 'origin.git'), other)
      fixture.commit(other, { file: 'c.txt', content: 'landed\n' })
      fixture.git(other, 'push', '-q', 'origin', 'ticket/01')
      lock('ticket/01')
      const driven = await run({ command: 'pull' })
      expect(driven.code).toBe(0)
      expect(readFileSync(join(fixture.work, 'c.txt'), 'utf8')).toBe('landed\n')
    })
  })

  describe('merge', () => {
    it('merges the base into the branch, pushes it, then lands it on the base by a fast-forward', async () => {
      fixture.pushBase('c.txt', 'base moved\n')
      const driven = await run()
      expect(driven.code).toBe(0)
      expect(readFileSync(join(fixture.work, 'c.txt'), 'utf8')).toBe('base moved\n')
      expect(fixture.remote('show', 'ticket/01:c.txt')).toBe('base moved\n')
      expect(tip('feat/base')).toBe(head())
      expect(fixture.remote('show', 'feat/base:b.txt')).toBe('ticket\n')
    })

    it('passes on a branch already merged, so that running it twice is safe', async () => {
      expect((await run()).code).toBe(0)
      const landed = tip('feat/base')
      const before = { pushes: pushes().length, forge: forgeCalls().length }

      const again = await run()
      expect(again.code).toBe(0)
      expect(again.answer).toEqual({})
      expect(tip('feat/base')).toBe(landed)
      expect({ pushes: pushes().length, forge: forgeCalls().length }).toEqual(before)
    })

    it('passes on a branch whose commits are on the base, without a check', async () => {
      fixture.git(fixture.work, 'push', '-q', 'origin', 'HEAD:refs/heads/feat/base')
      writeScenario(fixture.state, { reads: ['NONE'] })
      expect((await run()).code).toBe(0)
      expect(forgeCalls()).toEqual([])
    })

    it('passes, pushing nothing, on a branch whose changes are on the base already, as after a squash merge', async () => {
      fixture.pushBase('b.txt', 'ticket\n')
      writeScenario(fixture.state, { reads: ['NONE'] })
      const before = tip('feat/base')
      const driven = await run()
      expect(driven.code).toBe(0)
      expect(tip('feat/base')).toBe(before)
      expect(pushes()).toEqual([])
      expect(forgeCalls()).toEqual([])
    })

    it('fails with conflict, the merge aborted and nothing pushed, when the base conflicts in files', async () => {
      fixture.commit(fixture.work, { file: 'a.txt', content: 'ticket side\n' })
      fixture.pushBase('a.txt', 'base side\n')
      const driven = await run()
      expect(driven.code).toBe(1)
      expect(driven.answer.failureClass).toBe('conflict')
      expect(driven.answer.error).toContain('a.txt')
      expect(fixture.git(fixture.work, 'status', '--porcelain')).toBe('')
      expect(pushes()).toEqual([])
      expect(forgeCalls()).toEqual([])
    })

    it('fails with uncommitted on uncommitted work, but not on the records the factory keeps out of git', async () => {
      writeFileSync(join(fixture.work, '.git/info/exclude'), '**/.pipeline/\n')
      mkdirSync(join(fixture.work, 'docs/features/login/.pipeline/01'), { recursive: true })
      writeFileSync(join(fixture.work, 'docs/features/login/.pipeline/01/log.jsonl'), '{}\n')
      expect((await run()).code).toBe(0)
      writeFileSync(join(fixture.work, 'z.txt'), 'dirty\n')
      writeFileSync(join(fixture.work, 'b.txt'), 'dirty\n')
      const driven = await run()
      expect(driven.code).toBe(1)
      expect(driven.answer.failureClass).toBe('uncommitted')
      expect(driven.answer.error).toContain('b.txt z.txt')
    })

    it('sees the uncommitted work of the whole repository, from a subdirectory', async () => {
      mkdirSync(join(fixture.work, 'sub'))
      writeFileSync(join(fixture.work, 'b.txt'), 'dirty\n')
      const driven = await run({ cwd: join(fixture.work, 'sub') })
      expect(driven.code).toBe(1)
      expect(driven.answer.failureClass).toBe('uncommitted')
    })

    it('is blocked, aborting by hand, on a conflict whose merge cannot be aborted', async () => {
      fixture.commit(fixture.work, { file: 'a.txt', content: 'ticket side\n' })
      fixture.pushBase('a.txt', 'base side\n')
      const driven = await run({ env: { FAKE_GIT_ABORT_FAIL: '1' } })
      expect(driven.code).toBe(75)
      expect(driven.answer.error).toContain('could not be aborted')
      expect(driven.stderr).toContain('abort failed')
    })

    it('is blocked on a merge that fails without a conflict, which is not a conflict', async () => {
      const hook = join(fixture.work, '.git/hooks/pre-merge-commit')
      writeFileSync(hook, '#!/bin/sh\necho "merge refused by hook" >&2\nexit 1\n')
      chmodSync(hook, 0o755)
      fixture.pushBase('c.txt', 'base moved\n')
      const driven = await run()
      expect(driven.code).toBe(75)
      expect(driven.answer.failureClass).toBeUndefined()
      expect(fixture.git(fixture.work, 'status', '--porcelain')).toBe('')
      expect(forgeCalls()).toEqual([])
    })

    it('is blocked when the base is not on origin, which is not a conflict', async () => {
      const driven = await run({ base: 'nowhere' })
      expect(driven.code).toBe(75)
      expect(driven.answer.error).toContain('nowhere')
    })

    it('is blocked when origin cannot be fetched, and redacts the userinfo of the URL, an @ in it included', async () => {
      const driven = await run({ env: { FAKE_GIT_FETCH_FAIL: '1' } })
      expect(driven.code).toBe(75)
      expect(driven.stderr).toContain('http://***@127.0.0.1:1/gone.git/')
      expect(driven.stdout + driven.stderr).not.toContain('s3cret')
      expect(driven.stdout + driven.stderr).not.toContain('zzz')
      expect(forgeCalls()).toEqual([])
    })

    it('is blocked when the push of the branch is refused, before calling the forge', async () => {
      const other = join(fixture.root, 'other')
      fixture.git(fixture.root, 'clone', '-q', join(fixture.root, 'origin.git'), other)
      fixture.git(other, 'checkout', '-q', '-b', 'ticket/01')
      fixture.commit(other, { file: 'z.txt', content: 'elsewhere\n' })
      fixture.git(other, 'push', '-q', 'origin', 'ticket/01')
      const driven = await run()
      expect(driven.code).toBe(75)
      expect(forgeCalls()).toEqual([])
    })

    it.each([
      { title: 'the base branch', checkout: ['checkout', '-q', 'feat/base'], named: 'feat/base' },
      { title: 'main', checkout: ['checkout', '-q', '-b', 'main'], named: 'main' },
      { title: 'a detached HEAD', checkout: ['checkout', '-q', '--detach'], named: 'detached HEAD' },
    ])('refuses to deliver from $title, with a usage error, and pushes nothing', async ({ checkout, named }) => {
      fixture.git(fixture.work, ...checkout)
      const before = fixture.remote('for-each-ref', '--format=%(refname) %(objectname)')
      const driven = await run()
      expect(driven.code).toBe(2)
      expect(driven.stderr).toContain(named)
      expect(fixture.remote('for-each-ref', '--format=%(refname) %(objectname)')).toBe(before)
      expect(forgeCalls()).toEqual([])
    })

    describe('landing', () => {
      const moveBase = (file: string, content: string) => {
        const other = join(fixture.root, 'mover')
        fixture.git(fixture.root, 'clone', '-q', join(fixture.root, 'origin.git'), other)
        fixture.git(other, 'switch', '-q', '-c', 'base', 'origin/feat/base')
        return `cd '${other}' && echo '${content}'"$RANDOM" > '${file}' && "$REAL_GIT" add '${file}' && "$REAL_GIT" commit -qm move && "$REAL_GIT" push -q origin HEAD:refs/heads/feat/base`
      }

      it('merges the base and tries again, without forcing, when it moved while the branch landed', async () => {
        const driven = await run({ env: { FAKE_MOVE_CMD: moveBase('d.txt', 'moved') } })
        expect(driven.code).toBe(0)
        expect(fixture.remote('show', 'feat/base:d.txt')).toMatch(/^moved\d+\n$/)
        expect(fixture.remote('show', 'feat/base:b.txt')).toBe('ticket\n')
        expect(tip('feat/base')).toBe(head())
        expect(pushes().some((push) => /--force|-f\b/.test(push))).toBe(false)
      })

      it('waits for the checks of the commit that merges the moved base, and lands nothing when a check of it is red', async () => {
        const passed = [{ state: 'SUCCESS', name: 'build' }]
        writeScenario(fixture.state, { reads: [passed, passed, [{ state: 'FAILURE', name: 'lint' }]] })
        const driven = await run({ env: { FAKE_MOVE_CMD: moveBase('d.txt', 'moved') } })
        expect(driven.code).toBe(1)
        expect(driven.answer).toMatchObject({ failureClass: 'ci-red', handoff: { failedChecks: [{ name: 'lint' }] } })
        expect(fixture.remote('ls-tree', '--name-only', 'feat/base')).not.toContain('b.txt')
        expect(fixture.remote('show', 'ticket/01:d.txt')).toMatch(/^moved\d+\n$/)
      })

      it('is blocked, landing nothing, when no check registers for the commit that merges the moved base', async () => {
        writeScenario(fixture.state, { reads: [[{ state: 'SUCCESS', name: 'build' }]], commit: head() })
        const driven = await run({ env: { FAKE_MOVE_CMD: moveBase('d.txt', 'moved') } })
        expect(driven.code).toBe(75)
        expect(driven.answer.error).toContain('no check is registered')
        expect(driven.answer.error).toContain('adapters.forge.waitForPushChecks')
        expect(fixture.remote('ls-tree', '--name-only', 'feat/base')).not.toContain('b.txt')
      })

      it('merges the moved base and lands without calling the forge when the project does not wait for the checks of a push', async () => {
        writeScenario(fixture.state, { fail: { checks: true } })
        const driven = await run({ env: { FAKE_MOVE_CMD: moveBase('d.txt', 'moved') }, waitForPushChecks: false })
        expect(driven.code).toBe(0)
        expect(forgeCalls()).toEqual([])
        expect(fixture.remote('show', 'feat/base:b.txt')).toBe('ticket\n')
        expect(tip('feat/base')).toBe(head())
      })

      it('is blocked on the first refusal that is not a move, such as a protected base', async () => {
        const hook = join(fixture.root, 'origin.git/hooks/pre-receive')
        writeFileSync(
          hook,
          '#!/bin/sh\nwhile read old new ref; do\n  if [ "$ref" = refs/heads/feat/base ]; then echo "protected branch" >&2; exit 1; fi\ndone\nexit 0\n',
        )
        chmodSync(hook, 0o755)
        const before = tip('feat/base')
        const driven = await run()
        expect(driven.code).toBe(75)
        expect(driven.stderr).toContain('protected branch')
        expect(tip('feat/base')).toBe(before)
        expect(pushes().filter((push) => push.includes('refs/heads/feat/base'))).toHaveLength(1)
      })

      it('is blocked when the base moves on every round', async () => {
        const driven = await run({ env: { FAKE_MOVE_CMD: moveBase('d.txt', 'moved'), FAKE_MOVE_EVERY: '1' } })
        expect(driven.code).toBe(75)
        expect(driven.answer.error).toContain('moved 5 times')
      })

      it('says the base moved when the cap runs out on the checks of a landing retry', async () => {
        const passed = [{ state: 'SUCCESS', name: 'build' }]
        writeScenario(fixture.state, { reads: [passed, passed, [{ state: 'IN_PROGRESS', name: 'build' }]] })
        const driven = await run({ env: { FAKE_MOVE_CMD: moveBase('d.txt', 'moved') }, watchMs: 3_000 })
        expect(driven.code).toBe(75)
        expect(driven.answer.error).toContain('the checks have not concluded: build')
        expect(driven.answer.error).toContain('feat/base moved 1 time(s) while landing')
      })

      it('is blocked when origin cannot be fetched after the base moved, pushing nothing more', async () => {
        const driven = await run({
          env: { FAKE_MOVE_CMD: moveBase('d.txt', 'moved'), FAKE_GIT_FETCH_FAIL_AFTER_MOVE: '1' },
        })
        expect(driven.code).toBe(75)
        expect(pushes().filter((push) => push.includes('refs/heads/feat/base'))).toHaveLength(1)
      })
    })
  })

  describe('pull', () => {
    const sync = (options: DriveOptions = {}) => run({ command: 'pull', ...options })
    const landOnBranch = (file: string, content: string) => {
      fixture.git(fixture.work, 'push', '-q', 'origin', 'HEAD:refs/heads/ticket/01')
      const other = join(fixture.root, 'lander')
      fixture.git(fixture.root, 'clone', '-q', '-b', 'ticket/01', join(fixture.root, 'origin.git'), other)
      fixture.commit(other, { file, content })
      fixture.git(other, 'push', '-q', 'origin', 'HEAD:refs/heads/ticket/01')
    }

    it('merges what landed on the branch on origin into the working copy, and pushes nothing', async () => {
      landOnBranch('c.txt', 'landed\n')
      const driven = await sync()
      expect(driven.code).toBe(0)
      expect(readFileSync(join(fixture.work, 'c.txt'), 'utf8')).toBe('landed\n')
      expect(head()).toBe(tip('ticket/01'))
      expect(pushes()).toEqual([])
      expect(forgeCalls()).toEqual([])
    })

    it('passes on a branch up to date, or not on origin yet, so that running it twice is safe', async () => {
      const before = head()
      expect((await sync()).code).toBe(0)
      landOnBranch('c.txt', 'landed\n')
      expect((await sync()).code).toBe(0)
      const synced = head()
      const again = await sync()
      expect(again.code).toBe(0)
      expect(again.answer).toEqual({})
      expect(head()).toBe(synced)
      expect(synced).not.toBe(before)
    })

    it('fails with conflict, the merge aborted, when the branch on origin conflicts in files', async () => {
      landOnBranch('a.txt', 'landed side\n')
      fixture.commit(fixture.work, { file: 'a.txt', content: 'local side\n' })
      const driven = await sync()
      expect(driven.code).toBe(1)
      expect(driven.answer.failureClass).toBe('conflict')
      expect(driven.answer.error).toContain('a.txt')
      expect(fixture.git(fixture.work, 'status', '--porcelain')).toBe('')
      expect(pushes()).toEqual([])
    })

    it('fails with uncommitted on uncommitted work', async () => {
      writeFileSync(join(fixture.work, 'b.txt'), 'dirty\n')
      const driven = await sync()
      expect(driven.code).toBe(1)
      expect(driven.answer.failureClass).toBe('uncommitted')
    })

    it('is blocked when origin cannot be fetched', async () => {
      const driven = await sync({ env: { FAKE_GIT_FETCH_FAIL: '1' } })
      expect(driven.code).toBe(75)
    })
  })

  describe('ready-for-review', () => {
    it('merges the base into the branch before pushing it', async () => {
      fixture.pushBase('c.txt', 'base moved\n')
      expect((await review()).code).toBe(0)
      expect(readFileSync(join(fixture.work, 'c.txt'), 'utf8')).toBe('base moved\n')
      expect(fixture.remote('show', 'ticket/01:c.txt')).toBe('base moved\n')
    })

    it('lands nothing: the team merges the pull request', async () => {
      const before = tip('feat/base')
      expect((await review()).code).toBe(0)
      expect(tip('feat/base')).toBe(before)
    })

    it('fails with conflict, before calling the forge, on a merge conflict with the base', async () => {
      fixture.commit(fixture.work, { file: 'a.txt', content: 'ticket side\n' })
      fixture.pushBase('a.txt', 'base side\n')
      const driven = await review()
      expect(driven.code).toBe(1)
      expect(driven.answer.failureClass).toBe('conflict')
      expect(forgeCalls()).toEqual([])
    })

    it('fails with uncommitted on uncommitted work', async () => {
      writeFileSync(join(fixture.work, 'b.txt'), 'dirty\n')
      const driven = await review()
      expect(driven.code).toBe(1)
      expect(driven.answer.failureClass).toBe('uncommitted')
    })

    it('pushes the fix of a re-run to the branch it already pushed', async () => {
      expect((await review()).code).toBe(0)
      fixture.commit(fixture.work, { file: 'b.txt', content: 'fixed\n', message: 'fix the ci' })
      writeScenario(fixture.state, { prs: [{ id: 7 }], reads: [[{ state: 'SUCCESS', name: 'build' }]] })
      expect((await review()).code).toBe(0)
      expect(fixture.remote('log', '-1', '--format=%s', 'ticket/01').trim()).toBe('fix the ci')
    })

    it.each([
      { title: 'no describe handoff', remove: true, handoff: {} },
      { title: 'a handoff with no description', remove: false, handoff: {} },
      {
        title: 'a ticket’s description with no title',
        remove: false,
        handoff: { description: { kind: 'ticket', body: 'b' } },
      },
      {
        title: 'a ticket’s description with no body',
        remove: false,
        handoff: { description: { kind: 'ticket', title: 't' } },
      },
      {
        title: 'a feature’s description with no section',
        remove: false,
        handoff: { description: { kind: 'feature', featureTitle: 'f' } },
      },
      { title: 'a description of no kind', remove: false, handoff: { description: { title: 't', body: 'b' } } },
      {
        title: 'a latest attempt that wrote no handoff',
        remove: false,
        handoff: { description: { kind: 'ticket', title: 't', body: 'b' } },
        bare: true,
      },
    ])('refuses $title with a usage error, before anything', async ({ remove, handoff, bare }) => {
      rmSync(join(fixture.recordDir, 'ready-for-review--describe-1'), { recursive: true, force: true })
      if (!remove) {
        fixture.describeHandoff(handoff)
      }
      if (bare) {
        mkdirSync(join(fixture.recordDir, 'ready-for-review--describe-2'), { recursive: true })
      }
      const driven = await review()
      expect(driven.code).toBe(2)
      expect(pushes()).toEqual([])
      expect(forgeCalls()).toEqual([])
    })

    it('reads the latest attempt of describe', async () => {
      const second = join(fixture.recordDir, 'ready-for-review--describe-2')
      mkdirSync(second, { recursive: true })
      writeFileSync(
        join(second, 'handoff.json'),
        JSON.stringify({
          summary: 's',
          description: { kind: 'ticket', title: 'Latest title', body: 'Latest body' },
        }),
      )
      expect((await review()).code).toBe(0)
      const create = (forgeCalls().find((call) => call.slice(1, 3).join(' ') === 'pr create') ?? []).join(' ')
      expect(create).toContain('Latest title')
      expect(create).not.toContain('A title')
    })
  })
})
