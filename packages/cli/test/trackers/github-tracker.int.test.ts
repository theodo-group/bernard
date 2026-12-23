import { type ChildProcess, spawn } from 'node:child_process'
import { rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { readEnv } from '@bernard/contracts/env'
import type { Tracker } from '@bernard/contracts/tracker'
import { tempFolder } from '@bernard/testing/temp-folder'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { GITHUB_TRACKER_ENV } from '#cli/adapters/github/env.ts'
import { createGithubTracker } from '#cli/adapters/github/tracker.ts'
import { ConfigError } from '#cli/config.ts'

const SCRIPT = join(import.meta.dirname, '../../../../demo/scripts/stubs/github-stub.mjs')
const TOKEN = 'secret'
const STARTED_FIELDS = { Status: 'Dev team', 'Team progress': 'In progress' }

type StubState = {
  issues: { number: number; title: string; body: string | null; type?: string }[]
  subIssues: { parent: number; child: number }[]
  dependencies: { blocker: number; blocked: number }[]
  items: { issue: number; fields: Record<string, string>; moves: { field: string; to: string }[] }[]
}

const github = (vars: Record<string, string>, options: Partial<Parameters<typeof createGithubTracker>[1]> = {}) =>
  createGithubTracker(readEnv(GITHUB_TRACKER_ENV, vars), { statuses: {}, ...options })

describe('the GitHub tracker on the stub', () => {
  let stub: ChildProcess
  let dir: string
  let base = ''
  const RepoEnv = { GITHUB_TRACKER_REPO: 'acme/app', GITHUB_TRACKER_PROJECT: 'acme/1', GH_TOKEN: TOKEN }

  const state = async (): Promise<StubState> => (await fetch(`${base}/__issues`)).json()
  const itemsOf = async (issue: number) => (await state()).items.filter((item) => item.issue === issue)
  const tracker = (options: Partial<Parameters<typeof createGithubTracker>[1]> = {}): Tracker =>
    github({ ...RepoEnv, GITHUB_API_URL: base }, options)

  beforeAll(async () => {
    const probe = createServer()
    await new Promise<void>((resolve) => probe.listen(0, '127.0.0.1', resolve))
    const address = probe.address()
    const port = typeof address === 'object' && address !== null ? address.port : 0
    await new Promise((resolve) => probe.close(resolve))
    dir = tempFolder('github-tracker-')
    base = `http://127.0.0.1:${port}`
    stub = spawn('node', [SCRIPT], {
      env: {
        // biome-ignore lint/style/noProcessEnv: the stub runs on the machine's PATH
        PATH: process.env.PATH,
        GH_TOKEN: TOKEN,
        GITHUB_STUB_PORT: String(port),
        GITHUB_STUB_STATE: join(dir, 'issues.json'),
      },
      stdio: 'ignore',
    })
    for (let attempt = 0; attempt < 50; attempt++) {
      if (
        await state().then(
          () => true,
          () => false,
        )
      ) {
        return
      }
      await new Promise((resolve) => setTimeout(resolve, 100))
    }
    throw new Error('the GitHub stub did not start')
  })
  afterAll(() => {
    stub.kill()
    rmSync(dir, { recursive: true, force: true })
  })

  it('reads the title and the body of an issue', async () => {
    const seeded = (await state()).issues.find(({ number }) => number === 1)
    expect(await tracker().read('#1')).toEqual({ key: '#1', title: 'Expense reports', markdown: seeded?.body })
    expect(seeded?.body).toContain('## Use cases')
  })

  it('reads an issue with no body as an empty description', async () => {
    expect(await tracker().read('#3')).toEqual({ key: '#3', title: 'Expense storage and rules', markdown: '' })
  })

  it('throws on a refused read rather than calling the issue missing', async () => {
    const refused = github({ ...RepoEnv, GH_TOKEN: 'wrong', GITHUB_API_URL: base })
    await expect(refused.exists('#1')).rejects.toThrow('GitHub answered 401 to GET /issues/1')
  })

  it('finds an issue, and not a missing one nor a pull request', async () => {
    const found = tracker()
    expect(await found.exists('#1')).toBe(true)
    expect(await found.exists('#99')).toBe(false)
    expect(await found.exists('#2')).toBe(false)
  })

  describe('checkStatuses', () => {
    it('accepts statuses that the board holds', async () => {
      await expect(
        tracker({ statuses: { started: STARTED_FIELDS, done: { Status: 'Done' } } }).checkStatuses(),
      ).resolves.toBeUndefined()
    })

    it('names each bad mapping with its event: a missing field, a field that is not a single select, a missing option', async () => {
      const bad = tracker({
        statuses: {
          started: { Sprint: 'One', Notes: 'x', Status: 'Dev team' },
          done: { 'Team progress': 'Shipped' },
        },
      })
      const error = await bad.checkStatuses().catch((caught: unknown) => caught)
      expect(error).toBeInstanceOf(ConfigError)
      expect(String(error)).toContain('the field "Sprint" is not on the project board (started)')
      expect(String(error)).toContain('the field "Notes" is not a single select (started)')
      expect(String(error)).toContain('"Shipped" is not an option of the field "Team progress" (done)')
      expect(String(error)).not.toContain('Dev team')
    })

    it('reads a board owned by a user when the organization does not exist', async () => {
      const mine = github({ ...RepoEnv, GITHUB_TRACKER_PROJECT: 'octocat/1', GITHUB_API_URL: base })
      await expect(mine.checkStatuses()).resolves.toBeUndefined()
      const owned = github(
        { ...RepoEnv, GITHUB_TRACKER_PROJECT: 'octocat/1', GITHUB_API_URL: base },
        { statuses: { started: { Status: 'Nowhere' } } },
      )
      await expect(owned.checkStatuses()).rejects.toThrow('"Nowhere" is not an option of the field "Status" (started)')
    })

    it('refuses a project that cannot be read', async () => {
      const lost = github({ ...RepoEnv, GITHUB_TRACKER_PROJECT: 'nobody/1', GITHUB_API_URL: base })
      await expect(lost.checkStatuses()).rejects.toThrow(/project board cannot be read: .*nobody\/1/)
    })
  })

  describe('move', () => {
    it('refuses to move to an option the board lacks', async () => {
      const before = await state()
      await expect(tracker({ statuses: { started: { Status: 'Nowhere' } } }).move('#3', 'started')).rejects.toThrow(
        'the project board has no option "Nowhere" of a field "Status"',
      )
      expect((await state()).items).toEqual(before.items)
    })

    it('adds the issue to the board on its first move, sets both fields, and adds it once', async () => {
      const mover = tracker({ statuses: { started: STARTED_FIELDS, inReview: { 'Team progress': 'In review' } } })
      expect(await mover.move('#3', 'started')).toBe('Status: Dev team, Team progress: In progress')
      expect(await itemsOf(3)).toMatchObject([
        {
          issue: 3,
          fields: STARTED_FIELDS,
          moves: [
            { field: 'Status', to: 'Dev team' },
            { field: 'Team progress', to: 'In progress' },
          ],
        },
      ])
      expect(await mover.move('#3', 'inReview')).toBe('Team progress: In review')
      const items = await itemsOf(3)
      expect(items).toHaveLength(1)
      expect(items[0]?.moves.map(({ field, to }) => `${field}: ${to}`)).toEqual([
        'Status: Dev team',
        'Team progress: In progress',
        'Team progress: In review',
      ])
    })

    it('rewrites only the field that is not at the target when the other already is', async () => {
      const mover = tracker({
        statuses: { started: STARTED_FIELDS, blocked: { Status: 'Dev team', 'Team progress': 'In review' } },
      })
      await mover.move('#3', 'started')
      const before = (await itemsOf(3))[0]?.moves.length ?? 0
      expect(await mover.move('#3', 'blocked')).toBe('Status: Dev team, Team progress: In review')
      const items = await itemsOf(3)
      expect(items[0]?.fields).toEqual({ Status: 'Dev team', 'Team progress': 'In review' })
      expect(items[0]?.moves.slice(before)).toMatchObject([{ field: 'Team progress', to: 'In review' }])
    })

    it('does not rewrite fields that are all already at the target', async () => {
      const mover = tracker({ statuses: { started: STARTED_FIELDS } })
      await mover.move('#3', 'started')
      const before = (await itemsOf(3))[0]?.moves.length
      await mover.move('#3', 'started')
      expect((await itemsOf(3))[0]?.moves).toHaveLength(before ?? -1)
    })

    it('throws on a call GitHub refuses', async () => {
      await expect(tracker({ statuses: { started: STARTED_FIELDS } }).move('#99', 'started')).rejects.toThrow(
        '/graphql',
      )
    })
  })

  describe('create and link', () => {
    const creator = () => tracker({ create: { issueType: 'Task' } })
    const nextNumber = async () => Math.max(...(await state()).issues.map(({ number }) => number)) + 1

    it('creates an issue of the configured type, returns its key, and leaves it off the board', async () => {
      const expected = await nextNumber()
      const created = await creator().create({ title: 'Export', markdown: 'As CSV.' })
      expect(created).toBe(`#${expected}`)
      const after = await state()
      expect(after.issues.at(-1)).toMatchObject({ number: expected, title: 'Export', type: 'Task' })
      expect(after.items.map(({ issue }) => issue)).not.toContain(expected)
      expect(after.subIssues).toEqual([])
    })

    it('makes the issue a sub-issue of its parent by REST id', async () => {
      const expected = await nextNumber()
      const created = await creator().create({ title: 'Child', markdown: '', parent: '#1' })
      expect(created).toBe(`#${expected}`)
      expect((await state()).subIssues).toEqual([{ parent: 1, child: expected }])
    })

    it('returns the key of the issue it created when the parent refuses the sub-issue, and warns', async () => {
      const warn = vi.spyOn(console, 'error').mockImplementation(() => undefined)
      try {
        const expected = await nextNumber()
        expect(await creator().create({ title: 'Orphan', markdown: '', parent: '#99' })).toBe(`#${expected}`)
        expect(warn).toHaveBeenCalledWith(expect.stringContaining(`#${expected} is created but not a sub-issue of #99`))
      } finally {
        warn.mockRestore()
      }
    })

    it('refuses to create without a create setting', async () => {
      await expect(tracker().create({ title: 'A', markdown: '' })).rejects.toThrow(
        '`adapters.tracker.create` is not set',
      )
    })

    it('surfaces the issue type the organization refuses', async () => {
      await expect(tracker({ create: { issueType: 'Epic' } }).create({ title: 'A', markdown: '' })).rejects.toThrow(
        'GitHub answered 422 to POST /issues',
      )
    })

    it('blocks `to` by `from`', async () => {
      await tracker().link({ from: '#3', to: '#4' })
      expect((await state()).dependencies).toEqual([{ blocker: 3, blocked: 4 }])
    })
  })
})
