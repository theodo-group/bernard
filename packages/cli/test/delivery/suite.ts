import { spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { BranchName, FeatureName, TicketId } from '@bernard/contracts/ids'
import type { CommandAnswer } from '@bernard/contracts/step/command-answer'
import { tempFolder } from '@bernard/testing/temp-folder'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { DeliveryOptions } from '#cli/delivery/delivery.ts'
import { merge } from '#cli/delivery/merge.ts'
import { pull } from '#cli/delivery/pull.ts'
import { readyForReview } from '#cli/delivery/ready-for-review.ts'
import type { Forge } from '#cli/forges/forge.ts'
import {
  calls,
  conflictReadCount,
  type ForgeTool,
  installFake,
  madeReady,
  readCount,
  type Scenario,
  writeScenario,
} from '#cli-test/helpers/fakes/forges.ts'

vi.mock('#cli/time.ts', async (original) => ({
  ...(await original<typeof import('#cli/time.ts')>()),
  sleep: async (ms: number) => {
    vi.setSystemTime(Date.now() + ms)
  },
}))

/** Each forge, with its fake tool, and the state it gives each neutral state of a check in. */
export interface ForgeUnderTest {
  tool: ForgeTool
  create: (env: Record<string, string | undefined>, cwd: string) => Forge
  states: Record<string, string>
  /** The URL of pull request n. */
  url: (id: number) => string
  /** Whether a call opens a pull request, and whether it updates pull request n. */
  isCreate: (call: string[]) => boolean
  isUpdate: (call: string[], id: number) => boolean
}

/**
 * A `git` that cannot reach origin, failing with a raw URL, or the abort of a merge, when asked, and is the real one otherwise. It
 * logs each push, and before the first push to the base branch, or before each one with `FAKE_MOVE_EVERY`, runs `FAKE_MOVE_CMD`, a ticket landing meanwhile:
 * after it, `FAKE_GIT_FETCH_FAIL_AFTER_MOVE` fails the fetch. Before the first push to the ticket's branch, which follows
 * the run's first merge of the base, it runs `FAKE_MOVE_TICKET_CMD`.
 */
const FAKE_GIT = `#!/usr/bin/env bash
if [ "$1" = push ]; then echo "git $*" >> "$FAKE_FORGE/git.log"; fi
if [ "$1" = fetch ] && [ -n "\${FAKE_GIT_FETCH_FAIL_AFTER_MOVE:-}" ] && [ -e "$FAKE_FORGE/moved" ]; then
  echo "fatal: unable to access origin" >&2; exit 1
fi
if [ "$1" = push ] && [ -n "\${FAKE_MOVE_CMD:-}" ] && { [ ! -e "$FAKE_FORGE/moved" ] || [ -n "\${FAKE_MOVE_EVERY:-}" ]; } && [[ " $* " == *" HEAD:refs/heads/feat/base "* ]]; then
  touch "$FAKE_FORGE/moved"; bash -c "$FAKE_MOVE_CMD"
fi
if [ "$1" = push ] && [ -n "\${FAKE_MOVE_TICKET_CMD:-}" ] && [ ! -e "$FAKE_FORGE/moved-ticket" ] && [[ " $* " == *" HEAD:refs/heads/ticket/01 "* ]]; then
  touch "$FAKE_FORGE/moved-ticket"; bash -c "$FAKE_MOVE_TICKET_CMD"
fi
if { [ "$1" = fetch ] || [ "$1" = ls-remote ]; } && [ -n "\${FAKE_GIT_FETCH_FAIL:-}" ]; then
  echo "fatal: unable to access 'http://user:s3cret@zzz@127.0.0.1:1/gone.git/'" >&2; exit 1
fi
if [ "$1 $2" = "merge --abort" ] && [ -n "\${FAKE_GIT_ABORT_FAIL:-}" ]; then
  echo "abort failed" >&2; exit 1
fi
exec "$REAL_GIT" "$@"
`

const REAL_GIT = spawnSync('bash', ['-c', 'command -v git'], { encoding: 'utf8' }).stdout.trim()

/** A ticket's branch, `ticket/01`, one commit ahead of its base, `feat/base`, pushed to a bare origin. */
export function setUp(tool: ForgeTool) {
  const root = tempFolder('delivery-')
  seed(tool, root)
  const { state, recordDir, env, git, commit, work, origin } = gitIn(root)
  git(work, 'remote', 'set-url', 'origin', origin)
  const remote = (...args: string[]) => git(root, '--git-dir', origin, ...args)
  /** A commit another developer pushes to the base. */
  const pushBase = (file: string, content: string) => {
    const other = join(root, 'other')
    if (!existsSync(other)) {
      git(root, 'clone', '-q', origin, other)
    }
    git(other, 'checkout', '-q', 'feat/base')
    git(other, 'pull', '-q')
    commit(other, { file, content })
    git(other, 'push', '-q', 'origin', 'HEAD:feat/base')
  }
  /** What the `describe` step of the segment call left, as its handoff. */
  const describeHandoff = (handoff: Record<string, unknown>) => {
    const dir = join(recordDir, 'ready-for-review--describe-1')
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'handoff.json'), JSON.stringify({ summary: 'Described.', ...handoff }))
  }
  return { root, state, recordDir, env, git, commit, work, remote, pushBase, describeHandoff }
}

function seed(tool: ForgeTool, root: string): void {
  const { bin, state, git, commit, work, origin } = gitIn(root)
  installFake(tool, { bin, state })
  writeFileSync(join(bin, 'git'), FAKE_GIT)
  chmodSync(join(bin, 'git'), 0o755)
  git(root, 'init', '-q', '--bare', '-b', 'feat/base', origin)
  git(root, 'clone', '-q', origin, work)
  commit(work, { file: 'a.txt', content: 'one\n' })
  git(work, 'push', '-q', '-u', 'origin', 'HEAD:feat/base')
  git(work, 'checkout', '-q', '-b', 'ticket/01')
  commit(work, { file: 'b.txt', content: 'ticket\n' })
}

function gitIn(root: string) {
  const bin = join(root, 'bin')
  const state = join(root, 'state')
  const recordDir = join(root, 'record')
  const env: Record<string, string> = {
    // biome-ignore lint/style/noProcessEnv: the fakes run on the machine's node, and the command on its git
    PATH: `${bin}:${process.env.PATH}`,
    HOME: root,
    REAL_GIT,
    FAKE_FORGE: state,
    GIT_AUTHOR_NAME: 'T',
    GIT_AUTHOR_EMAIL: 't@example.test',
    GIT_COMMITTER_NAME: 'T',
    GIT_COMMITTER_EMAIL: 't@example.test',
  }
  const git = (cwd: string, ...args: string[]) => {
    const result = spawnSync(REAL_GIT, args, { cwd, env, encoding: 'utf8' })
    if (result.status !== 0) {
      throw new Error(`git ${args.join(' ')}: ${result.stderr}`)
    }
    return result.stdout
  }
  const commit = (
    cwd: string,
    { file, content, message = `edit ${file}` }: { file: string; content: string; message?: string },
  ) => {
    writeFileSync(join(cwd, file), content)
    git(cwd, 'add', file)
    git(cwd, 'commit', '-q', '-m', message)
  }
  return { bin, state, recordDir, env, git, commit, work: join(root, 'work'), origin: join(root, 'origin.git') }
}

export type Fixture = ReturnType<typeof setUp>

export interface Driven {
  code: number
  answer: CommandAnswer
  stdout: string
  stderr: string
}

const POLL_MS = 5

/** Runs a command on a clock that only its polls move: a window lasts as many reads as it holds polls, however slow each read is. */
export interface DriveOptions {
  command?: 'merge' | 'pull' | 'ready-for-review'
  base?: string
  cwd?: string
  env?: Record<string, string>
  registerPolls?: number
  watchPolls?: number
  /** The downstream of a feature, which has no ticket. */
  downstream?: boolean
  /** `adapters.forge.waitForPushChecks`: `true` when left out, as the config's default. */
  waitForPushChecks?: boolean
}

const STEPS = { merge: 'merge--land', pull: 'sync--pull', 'ready-for-review': 'ready-for-review--publish' }

const COMMANDS = { merge, pull, 'ready-for-review': readyForReview }

export async function drive(
  fixture: Fixture,
  options: DriveOptions & { forge: (env: Record<string, string | undefined>, cwd: string) => Forge },
): Promise<Driven> {
  const env = { ...fixture.env, ...options.env }
  const cwd = options.cwd ?? fixture.work
  const stdout: string[] = []
  const stderr: string[] = []
  const delivery: DeliveryOptions = {
    cwd,
    env,
    base: BranchName.parse(options.base ?? 'feat/base'),
    feature: FeatureName.parse('1'),
    ...(options.downstream !== true && { ticket: TicketId.parse('01') }),
    plan: 'docs/features/1/plan.md',
    recordDir: fixture.recordDir,
    step: STEPS[options.command ?? 'merge'],
    forge: options.forge(env, cwd),
    waitForPushChecks: options.waitForPushChecks ?? true,
    out: (line) => stdout.push(line),
    err: (line) => stderr.push(line),
    timing: {
      registerMs: (options.registerPolls ?? 0) * POLL_MS,
      watchMs: (options.watchPolls ?? 1_000) * POLL_MS,
      pollMs: POLL_MS,
    },
  }
  vi.useFakeTimers({ toFake: ['Date'] })
  try {
    const { code, answer } = await COMMANDS[options.command ?? 'merge'](delivery)
    return { code, answer, stdout: stdout.join('\n'), stderr: stderr.join('\n') }
  } finally {
    vi.useRealTimers()
  }
}

export function describeForge(forge: ForgeUnderTest) {
  describe(`bernard merge and ready-for-review on ${forge.tool}`, () => {
    let fixture: Fixture
    const scenario = (value: Scenario) => writeScenario(fixture.state, value)
    /** Each read of the checks, as `state name` pairs in the neutral states, or `NONE`. */
    const reads = (...lists: (string[] | 'NONE')[]): NonNullable<Scenario['reads']> =>
      lists.map((list) =>
        list === 'NONE'
          ? 'NONE'
          : list.map((entry) => {
              const [state = '', name = ''] = entry.split(' ')
              return { state: forge.states[state] ?? state, name }
            }),
      )
    const merging = (options: DriveOptions = {}) => drive(fixture, { forge: forge.create, ...options })
    const reviewing = (options: DriveOptions = {}) =>
      drive(fixture, { forge: forge.create, command: 'ready-for-review', ...options })
    const forgeCalls = () => calls(fixture.state)

    beforeEach(() => {
      fixture = setUp(forge.tool)
      fixture.describeHandoff({ description: { kind: 'ticket', title: 'A title', body: 'The body' } })
      scenario({ reads: reads(['passed build']) })
    })
    afterEach(() => rmSync(fixture.root, { recursive: true, force: true }))

    describe('merge', () => {
      it('waits for the checks of the pushed commit, then lands the branch on its base with no pull request', async () => {
        const pushed = fixture.git(fixture.work, 'rev-parse', 'HEAD').trim()
        scenario({ reads: reads(['passed build']), commit: pushed })
        const driven = await merging()
        expect(driven.code).toBe(0)
        expect(driven.answer).toEqual({})
        expect(fixture.remote('rev-parse', 'feat/base').trim()).toBe(
          fixture.git(fixture.work, 'rev-parse', 'HEAD').trim(),
        )
        expect(forgeCalls().some(forge.isCreate)).toBe(false)
      })

      it('polls again while a check of the push is pending, then lands the branch', async () => {
        scenario({ reads: reads(['pending build'], ['passed build'], ['passed build']) })
        const driven = await merging()
        expect(driven.code).toBe(0)
        expect(readCount(fixture.state)).toBe(3)
        expect(fixture.remote('rev-parse', 'feat/base').trim()).toBe(
          fixture.git(fixture.work, 'rev-parse', 'HEAD').trim(),
        )
      })

      it('fails with ci-red and the failed checks, landing nothing, when a check of the push is red', async () => {
        scenario({ reads: reads(['failed lint']) })
        const before = fixture.remote('rev-parse', 'feat/base')
        const driven = await merging()
        expect(driven.code).toBe(1)
        expect(driven.answer).toMatchObject({
          failureClass: 'ci-red',
          handoff: { failedChecks: [{ name: 'lint', link: expect.any(String) }] },
        })
        expect(fixture.remote('rev-parse', 'feat/base')).toBe(before)
      })

      it('is blocked, landing nothing, when no check is registered for the push', async () => {
        scenario({ reads: reads('NONE') })
        const before = fixture.remote('rev-parse', 'feat/base')
        const driven = await merging()
        expect(driven.code).toBe(75)
        expect(driven.answer.error).toContain('no check is registered')
        expect(driven.answer.error).toContain('adapters.forge.waitForPushChecks')
        expect(fixture.remote('rev-parse', 'feat/base')).toBe(before)
      })

      it('lands the branch without calling the forge when the project does not wait for the checks of a push', async () => {
        scenario({ fail: { checks: true } })
        const driven = await merging({ waitForPushChecks: false })
        expect(driven.code).toBe(0)
        expect(driven.answer).toEqual({})
        expect(forgeCalls()).toEqual([])
        expect(fixture.remote('rev-parse', 'feat/base').trim()).toBe(
          fixture.git(fixture.work, 'rev-parse', 'HEAD').trim(),
        )
      })

      it('is blocked when the checks of the push cannot be read', async () => {
        scenario({ fail: { checks: true } })
        const driven = await merging()
        expect(driven.code).toBe(75)
        expect(driven.stderr).toContain('connection reset')
      })
    })

    describe('ready-for-review', () => {
      it("opens the ticket's pull request against its base from the handoff of describe, and waits for green", async () => {
        const driven = await reviewing()
        expect(driven.code).toBe(0)
        expect(driven.answer).toEqual({})
        expect(driven.stdout).toContain(`opened ${forge.url(7)}`)
        const create = forgeCalls().find(forge.isCreate) ?? []
        expect(create).toEqual(expect.arrayContaining([expect.stringContaining('feat/base')]))
        expect(create.some((arg) => arg.endsWith('A title'))).toBe(true)
        expect(create.some((arg) => arg.endsWith('The body'))).toBe(true)
        expect(fixture.remote('rev-parse', 'ticket/01').trim()).toBe(
          fixture.git(fixture.work, 'rev-parse', 'HEAD').trim(),
        )
        expect(fixture.remote('rev-parse', 'feat/base').trim()).not.toBe(
          fixture.git(fixture.work, 'rev-parse', 'HEAD').trim(),
        )
      })

      it("opens the feature's pull request from the downstream: the title, the plan, the closing line and the section", async () => {
        mkdirSync(join(fixture.work, 'docs/features/1'), { recursive: true })
        fixture.commit(fixture.work, { file: 'docs/features/1/plan.md', content: 'The plan\n' })
        fixture.describeHandoff({
          description: {
            kind: 'feature',
            featureTitle: 'feat: the feature',
            featureSection: 'What the feature does.',
            featureCloses: 'Closes #12',
          },
        })
        const driven = await reviewing({ downstream: true })
        expect(driven.code).toBe(0)
        const create = forgeCalls().find(forge.isCreate) ?? []
        expect(create.some((arg) => arg.endsWith('feat: the feature'))).toBe(true)
        expect(
          create.some((arg) => arg.includes('Plan: `docs/features/1/plan.md`\n\nCloses #12\n\nWhat the feature does.')),
        ).toBe(true)
      })

      it("names no plan in the feature's pull request when the feature has none", async () => {
        fixture.describeHandoff({
          description: {
            kind: 'feature',
            featureTitle: 'feat: the feature',
            featureSection: 'What the feature does.',
            featureCloses: 'Closes #12',
          },
        })
        const driven = await reviewing({ downstream: true })
        expect(driven.code).toBe(0)
        const create = forgeCalls().find(forge.isCreate) ?? []
        expect(create.some((arg) => arg.includes('Closes #12\n\nWhat the feature does.'))).toBe(true)
        expect(create.some((arg) => arg.includes('Plan:'))).toBe(false)
      })

      it('updates the open pull request, with its base and body, instead of opening another', async () => {
        scenario({ prs: [{ id: 12 }], reads: reads(['passed build']) })
        const driven = await reviewing()
        expect(driven.code).toBe(0)
        expect(driven.stdout).toContain(`updated ${forge.url(12)}`)
        const update = forgeCalls().find((call) => forge.isUpdate(call, 12)) ?? []
        expect(update.some((arg) => arg.endsWith('feat/base'))).toBe(true)
        expect(update.some((arg) => arg.endsWith('The body'))).toBe(true)
        expect(forgeCalls().some(forge.isCreate)).toBe(false)
      })

      it('takes an open draft out of draft once it is green with no conflict', async () => {
        scenario({ prs: [{ id: 12, draft: true }], reads: reads(['passed build']) })
        const driven = await reviewing()
        expect(driven.code).toBe(0)
        expect(madeReady(fixture.state)).toEqual([12])
        expect(driven.stdout).toContain(`took ${forge.url(12)} out of draft`)
      })

      it.each([
        { title: 'it opened', prs: [] },
        { title: 'already open that is not a draft', prs: [{ id: 12 }] },
      ])('leaves out of the draft change a pull request $title', async ({ prs }) => {
        scenario({ prs, reads: reads(['passed build']), fail: { ready: true } })
        const driven = await reviewing()
        expect(driven.code).toBe(0)
        expect(driven.stdout).not.toContain('out of draft')
      })

      it.each([
        { title: 'a red check', code: 1, watched: { reads: reads(['failed lint']) } },
        { title: 'no registered check', code: 75, watched: { reads: reads('NONE') } },
        {
          title: 'a check that never concludes',
          code: 75,
          watched: { reads: reads(['pending build']) },
          watchPolls: 2,
        },
        {
          title: 'a conflict with its base',
          code: 1,
          watched: { reads: reads(['passed build']), conflicts: ['CONFLICT'] },
        },
      ])('keeps a draft on $title', async ({ code, watched, watchPolls }) => {
        scenario({ prs: [{ id: 12, draft: true }], ...watched })
        expect((await reviewing({ ...(watchPolls && { watchPolls }) })).code).toBe(code)
        expect(madeReady(fixture.state)).toEqual([])
      })

      it('is blocked when the forge refuses to take the draft out of draft, then ready on a retry', async () => {
        const draft = { prs: [{ id: 12, draft: true }], reads: reads(['passed build']) }
        scenario({ ...draft, fail: { ready: true } })
        const refused = await reviewing()
        expect(refused.code).toBe(75)
        expect(refused.stderr).toContain('ready refused')
        expect(refused.answer.error).toContain('out of draft')
        scenario(draft)
        expect((await reviewing()).code).toBe(0)
        expect(madeReady(fixture.state)).toEqual([12])
      })

      it('takes a draft out of draft once, however many times it runs', async () => {
        scenario({ prs: [{ id: 12, draft: true }], reads: reads(['passed build']) })
        expect((await reviewing()).code).toBe(0)
        expect((await reviewing()).code).toBe(0)
        expect(madeReady(fixture.state)).toEqual([12])
      })

      it("never edits a fork's or a colleague's pull request from a branch of the same name, and opens its own", async () => {
        scenario({
          prs: [
            { id: 5, fork: true },
            { id: 6, mine: false },
          ],
          reads: reads(['passed build']),
        })
        const driven = await reviewing()
        expect(driven.code).toBe(0)
        expect(driven.stdout).toContain(`opened ${forge.url(7)}`)
        expect(forgeCalls().some((call) => forge.isUpdate(call, 5) || forge.isUpdate(call, 6))).toBe(false)
      })

      it('is blocked, without opening another pull request, when the open ones cannot be listed', async () => {
        scenario({ fail: { list: true } })
        const driven = await reviewing()
        expect(driven.code).toBe(75)
        expect(driven.stderr).toContain('api error')
        expect(forgeCalls().some(forge.isCreate)).toBe(false)
      })

      it.each([
        { title: 'open the pull request', refused: { fail: { create: true } } },
        { title: 'open anything, though it exits cleanly', refused: { fail: { createEmpty: true } } },
        { title: 'update the pull request', refused: { fail: { edit: true }, prs: [{ id: 12 }] } },
      ])('is blocked when the forge refuses to $title', async ({ refused }) => {
        scenario(refused)
        const driven = await reviewing()
        expect(driven.code).toBe(75)
      })

      it('fails with ci-red and the failed checks, in the forge’s own words, when a check failed', async () => {
        scenario({ reads: reads(['failed lint']) })
        const driven = await reviewing()
        expect(driven.code).toBe(1)
        expect(driven.answer).toMatchObject({
          failureClass: 'ci-red',
          handoff: {
            failedChecks: [{ name: 'lint', state: forge.states.failed, link: expect.stringMatching(/^https:/) }],
          },
        })
        expect(driven.stdout).not.toContain('passed')
      })

      it('calls the CI red when a check failed beside one still pending', async () => {
        scenario({ reads: reads(['pending deploy', 'failed lint']) })
        const driven = await reviewing()
        expect(driven.code).toBe(1)
        expect(driven.answer.failureClass).toBe('ci-red')
      })

      it('keeps polling checks that have not concluded, then is blocked, neither red nor green', async () => {
        scenario({ reads: reads(['pending build']) })
        const driven = await reviewing({ watchPolls: 2 })
        expect(driven.code).toBe(75)
        expect(driven.answer.error).toContain('have not concluded: build')
        expect(readCount(fixture.state)).toBe(3)
      })

      it('is blocked on the wait budget when it runs out before a check is registered', async () => {
        scenario({ reads: reads('NONE') })
        const driven = await reviewing({ registerPolls: 4, watchPolls: 2 })
        expect(driven.code).toBe(75)
        expect(driven.answer.error).toContain('no check is registered yet, and the wait ran out of time')
      })

      it('polls again while a check is pending inside the watch window, then is ready', async () => {
        scenario({ reads: reads(['pending build'], ['passed build'], ['passed build']) })
        expect((await reviewing()).code).toBe(0)
        expect(readCount(fixture.state)).toBe(3)
      })

      it('is ready only once two reads give the same set of checks', async () => {
        scenario({ reads: reads(['passed build'], ['passed build', 'passed test'], ['passed build', 'passed test']) })
        expect((await reviewing()).code).toBe(0)
        expect(readCount(fixture.state)).toBe(3)
      })

      it('is not ready before the registration window is over: a check a slower CI posts late is seen', async () => {
        scenario({
          reads: reads(['passed build'], ['passed build'], ['passed build'], ['passed build', 'failed external']),
        })
        const driven = await reviewing({ registerPolls: 4 })
        expect(driven.code).toBe(1)
        expect(driven.answer.handoff).toMatchObject({ failedChecks: [{ name: 'external' }] })
      })

      it('is blocked on the wait budget when every check passes but the set changes on each read', async () => {
        scenario({ reads: reads(...Array.from({ length: 40 }, (_, index) => [index % 2 ? 'passed b' : 'passed a'])) })
        const driven = await reviewing({ watchPolls: 20 })
        expect(driven.code).toBe(75)
        expect(driven.answer.error).toContain('keep changing')
      })

      it('is blocked, never ready, when the checks cannot be read', async () => {
        scenario({ fail: { checks: true } })
        const driven = await reviewing()
        expect(driven.code).toBe(75)
        expect(driven.stderr).toContain('connection reset')
      })

      it('waits for the first check to register, then is ready', async () => {
        scenario({ reads: reads('NONE', 'NONE', ['passed build'], ['passed build']) })
        expect((await reviewing({ registerPolls: 3 })).code).toBe(0)
      })

      it('is blocked when no check is ever registered', async () => {
        scenario({ reads: reads('NONE') })
        const driven = await reviewing()
        expect(driven.code).toBe(75)
        expect(driven.answer.error).toContain('no check is registered')
        expect(driven.answer.error).not.toContain('waitForPushChecks')
      })

      it.skipIf(!('approval' in forge.states))(
        'is blocked, not red, on a check that waits for an approval',
        async () => {
          scenario({ reads: reads(['approval deploy']) })
          const driven = await reviewing()
          expect(driven.code).toBe(75)
          expect(driven.answer.error).toContain('deploy')
          expect(driven.answer.failureClass).toBeUndefined()
        },
      )

      describe('the conflict of the pull request with its base', () => {
        const pushes = () => readFileSync(join(fixture.state, 'git.log'), 'utf8').split('\n').filter(Boolean)
        const parentsOf = (branch: string) =>
          fixture.remote('rev-list', '--parents', '-n', '1', branch).trim().split(' ').length - 1
        const movesBase = () => {
          const clone = join(fixture.root, 'mover')
          const identity = '-c user.name=mover -c user.email=mover@example.com'
          return {
            env: {
              FAKE_MOVE_TICKET_CMD: `"$REAL_GIT" clone -q '${join(fixture.root, 'origin.git')}' '${clone}' && cd '${clone}' && "$REAL_GIT" checkout -q feat/base && printf 'moved\\n' > c.txt && "$REAL_GIT" add c.txt && "$REAL_GIT" ${identity} commit -q -m move && "$REAL_GIT" push -q origin HEAD:refs/heads/feat/base`,
            },
          }
        }

        it('merges the base once into a pull request that conflicts with it, pushes it and waits again', async () => {
          scenario({ reads: reads(['passed build']), conflicts: ['CONFLICT', 'CLEAN'] })
          const driven = await reviewing(movesBase())
          expect(driven.code).toBe(0)
          expect(parentsOf('ticket/01')).toBe(2)
          expect(pushes()).toHaveLength(2)
          expect(fixture.remote('show', 'ticket/01:c.txt')).toBe('moved\n')
          expect(conflictReadCount(fixture.state)).toBe(2)
        })

        it('fails with conflict when the pull request still conflicts after that merge', async () => {
          scenario({ reads: reads(['passed build']), conflicts: ['CONFLICT'] })
          const driven = await reviewing(movesBase())
          expect(driven.code).toBe(1)
          expect(driven.answer.failureClass).toBe('conflict')
          expect(parentsOf('ticket/01')).toBe(2)
        })

        it('merges the base and waits again when a conflict shows on the last read, after green checks', async () => {
          scenario({ reads: reads(['passed build']), conflicts: ['CLEAN', 'CONFLICT', 'CLEAN'] })
          const driven = await reviewing(movesBase())
          expect(driven.code).toBe(0)
          expect(parentsOf('ticket/01')).toBe(2)
          expect(conflictReadCount(fixture.state)).toBe(3)
        })

        it('reads again a conflict the forge has not computed yet, merging nothing', async () => {
          scenario({
            reads: reads('NONE', 'NONE', ['passed build'], ['passed build']),
            conflicts: ['UNKNOWN', 'UNKNOWN', 'CLEAN'],
          })
          const driven = await reviewing({ registerPolls: 3 })
          expect(driven.code).toBe(0)
          expect(pushes()).toHaveLength(1)
        })

        it('is blocked, never ready, when the forge refuses to say whether the pull request conflicts', async () => {
          scenario({ reads: reads(['passed build']), fail: { conflicts: true } })
          const driven = await reviewing()
          expect(driven.code).toBe(75)
          expect(driven.stderr).toContain('connection reset')
        })
      })
    })
  })
}
