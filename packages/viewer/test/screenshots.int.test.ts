import { spawn } from 'node:child_process'
import { once } from 'node:events'
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { text } from 'node:stream/consumers'
import { tempFolder } from '@bernard/testing/temp-folder'
import { waiting } from '@bernard/testing/waits'
import type { Page } from 'playwright'
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { parse } from 'yaml'
import { serveFixture } from '#viewer/screenshots/fixture-server.ts'
import { shoot as shootPages } from '#viewer/screenshots/shoot.ts'
import { skipsBrowserTests } from './browser/chromium.ts'

const repo = join(import.meta.dirname, '..', '..', '..')
const FIXTURE = join(repo, 'fixtures', 'viewer-run')

const copies = () => readdirSync(tmpdir()).filter((name) => name.startsWith('bernard-fixture-'))

let dir: string
let dist: string

beforeEach(() => {
  dir = tempFolder('bernard-shoot-')
  dist = join(dir, 'dist')
  mkdirSync(dist)
  writeFileSync(join(dist, 'index.html'), 'the page')
})

afterEach(() => rmSync(dir, { recursive: true, force: true }))

function copyOfFixture() {
  const copy = join(dir, 'fixture')
  cpSync(FIXTURE, copy, { recursive: true })
  return copy
}

describe('serveFixture', () => {
  // WARNING: the other test files copy the fixture into the machine's temp folder meanwhile: these tests count the copies in their own.
  beforeEach(() => {
    vi.stubEnv('TMPDIR', dir)
  })
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('serves the fixture runs, the later of expense-reports resuming the earlier, a run recording decisions, and a run that prepares its environment', async () => {
    const { url, run, close } = await serveFixture({ source: FIXTURE, dist })
    try {
      expect(run).toBe('20261104-091500')
      const runs = await (await fetch(`${url}/api/runs`)).json()
      expect(runs).toEqual([
        expect.objectContaining({
          id: expect.any(String),
          feature: 'payroll-export',
          status: 'preparing',
          environment: { where: '262-plan', action: 'wait', waited: 1.5 },
        }),
        expect.objectContaining({
          id: '20261104-091500',
          feature: 'expense-reports',
          resumes: '20261103-141000',
        }),
        expect.objectContaining({
          id: '20261103-141000',
          feature: 'expense-reports',
          status: 'stalled',
          resumedBy: '20261104-091500',
        }),
        expect.objectContaining({
          id: '20261102-160000',
          feature: 'vat-rates',
          status: 'stalled',
        }),
        expect.objectContaining({
          id: '20261101-090000',
          feature: 'fuel-cards',
          status: 'stalled',
        }),
      ])
    } finally {
      close()
    }
  })

  it('refuses to start a run', async () => {
    const { url, close } = await serveFixture({ source: FIXTURE, dist })
    try {
      const start = await fetch(`${url}/api/run`, {
        method: 'POST',
        headers: { origin: url, 'content-type': 'application/json' },
        body: JSON.stringify({ launch: 'screenshot', feature: 'expense-reports', fresh: false }),
      })
      expect(await start.json()).toMatchObject({ why: 'refused' })
    } finally {
      close()
    }
  })

  it('dates each fixture run at a fixed time, the earlier run before the later one, whenever the fixture was checked out', async () => {
    const { url, close } = await serveFixture({ source: FIXTURE, dist })
    try {
      const runs = await (await fetch(`${url}/api/runs`)).json()
      expect(runs).toContainEqual(
        expect.objectContaining({ id: '20261104-091500', updatedAt: '2026-11-04T09:55:00.000Z' }),
      )
      expect(runs).toContainEqual(
        expect.objectContaining({ id: '20261103-141000', updatedAt: '2026-11-03T14:14:00.000Z' }),
      )
    } finally {
      close()
    }
  })

  it('rejects a fixture that lacks a file of its run', async () => {
    const copy = copyOfFixture()
    rmSync(join(copy, '20261104-091500', 'machines.json'))
    const before = copies()
    await expect(serveFixture({ source: copy, dist })).rejects.toThrow('has no machines')
    expect(copies()).toEqual(before)
  })

  it('rejects a live run copied from a fixture run with no pipeline line', async () => {
    const copy = copyOfFixture()
    const trace = join(copy, '20261104-091500', 'events.jsonl')
    writeFileSync(
      trace,
      readFileSync(trace, 'utf8')
        .split('\n')
        .filter((line) => !line.includes('"run.pipeline"'))
        .join('\n'),
    )
    const before = copies()
    await expect(serveFixture({ source: copy, dist, running: true })).rejects.toThrow('has no pipeline line')
    expect(copies()).toEqual(before)
  })

  it.each([
    ['trace', 'events.jsonl'],
    ['machines', 'machines.json'],
    ['snapshots', 'snapshots'],
  ])('rejects a fixture whose earlier run lacks its %s', async (missing, file) => {
    const copy = copyOfFixture()
    rmSync(join(copy, '20261103-141000', file), { recursive: true })
    const before = copies()
    await expect(serveFixture({ source: copy, dist })).rejects.toThrow(`run 20261103-141000 has no ${missing}`)
    expect(copies()).toEqual(before)
  })

  it('picks the run no other run resumed, even when a resumed run sorts first', async () => {
    const copy = copyOfFixture()
    renameSync(join(copy, '20261103-141000'), join(copy, '20261105-100000'))
    const { run, close } = await serveFixture({ source: copy, dist })
    close()
    expect(run).toBe('20261104-091500')
  })

  it('leaves a run selectable when a later run of its feature is a plain run', async () => {
    const copy = copyOfFixture()
    renameSync(join(copy, '20261103-141000'), join(copy, '20261105-100000'))
    writeFileSync(
      join(copy, '20261104-091500', 'run.json'),
      JSON.stringify({ feature: 'expense-reports', command: 'run', pid: 1, startedAt: '2026-11-04T09:15:00.000Z' }),
    )
    const { run, close } = await serveFixture({ source: copy, dist })
    close()
    expect(run).toBe('20261105-100000')
  })

  it('ignores a later resume run of another feature when picking the run', async () => {
    const copy = copyOfFixture()
    const other = join(copy, '20261102-100000')
    cpSync(join(copy, '20261103-141000'), other, { recursive: true })
    writeFileSync(
      join(other, 'run.json'),
      JSON.stringify({ feature: 'payroll-export', command: 'resume', pid: 3, startedAt: '2026-11-06T10:00:00.000Z' }),
    )
    const { run, close } = await serveFixture({ source: copy, dist })
    close()
    expect(run).toBe('20261104-091500')
  })

  it('rejects a fixture that does not exist', async () => {
    await expect(serveFixture({ source: join(dir, 'nowhere'), dist })).rejects.toThrow('the fixture is not there')
  })

  it('rejects a fixture with no run in it', async () => {
    const empty = join(dir, 'empty')
    mkdirSync(empty)
    await expect(serveFixture({ source: empty, dist })).rejects.toThrow('no run in')
  })

  it('refuses to serve a dist with no built viewer', async () => {
    rmSync(join(dist, 'index.html'))
    await expect(serveFixture({ source: FIXTURE, dist })).rejects.toThrow('no viewer built')
  })
})

describe('the screenshots workflow', () => {
  const workflow = parse(readFileSync(join(repo, '.github', 'workflows', 'screenshots.yml'), 'utf8'))

  it('triggers the check job on pull requests and the update job on main, each on the same paths', () => {
    const paths = [
      'packages/viewer/**',
      'packages/telemetry/**',
      'packages/contracts/**',
      'pnpm-lock.yaml',
      'fixtures/viewer-run/**',
      'packages/viewer/screenshots/**',
      '.github/workflows/screenshots.yml',
    ]
    expect(Object.keys(workflow.jobs)).toEqual(['check', 'update'])
    expect(workflow.jobs.check.if).toBe("github.event_name == 'pull_request'")
    expect(workflow.jobs.update.if).toBe("github.event_name == 'push'")
    expect(workflow.on.pull_request.paths).toEqual(paths)
    expect(workflow.on.push.paths).toEqual(paths)
    expect(workflow.on.push.branches).toEqual(['main'])
  })

  it('runs the script in the check job, and commits only the screenshots with [skip ci] in the update job', () => {
    const run = (job: string) => workflow.jobs[job].steps.map((step: { run?: string }) => step.run ?? '')
    expect(run('check')).toContain('pnpm docs:screenshots --dry-run')
    expect(run('update')).toContain('pnpm docs:screenshots')
    const commit = run('update').find((line: string) => line.includes('git commit'))
    expect(commit).toContain('git add docs/assets/screenshots\n')
    expect(commit).toContain('[skip ci]')
  })

  it('runs both jobs in the Playwright image of the installed Playwright', () => {
    const { version } = JSON.parse(
      readFileSync(join(repo, 'packages', 'viewer', 'node_modules', 'playwright', 'package.json'), 'utf8'),
    )
    const image = `mcr.microsoft.com/playwright:v${version}-resolute`
    expect(workflow.jobs.check.container).toBe(image)
    expect(workflow.jobs.update.container).toBe(image)
  })

  it('lets only the update job write to the repository', () => {
    expect(workflow.permissions).toEqual({ contents: 'read' })
    expect(workflow.jobs.update.permissions).toEqual({ contents: 'write' })
    expect(workflow.jobs.check.permissions).toBeUndefined()
  })
})

const REAL_DIST = join(repo, 'dist', 'viewer')
const SHOOT = join(repo, 'packages', 'viewer', 'screenshots', 'shoot.ts')
const SHOTS = ['home.png', 'run.png', 'session.png', 'handoff.png', 'select.png', 'earlier.png', 'project.png']

async function shoot(args: string[]) {
  const child = spawn(process.execPath, [SHOOT, ...args], { stdio: ['ignore', 'pipe', 'pipe'] })
  onTestFinished(() => void child.kill('SIGKILL'))
  const [closed, stdout, stderr] = await waiting(
    () => `the shoot script to end, given ${args.join(' ')}`,
    () => Promise.all([once(child, 'close'), text(child.stdout), text(child.stderr)]),
  )
  return { status: closed[0], stdout, stderr }
}

describe('the shoot script, given a bad option', () => {
  const aShotsFile = (shots: unknown) => {
    const file = join(dir, 'shots.json')
    writeFileSync(file, typeof shots === 'string' ? shots : JSON.stringify(shots))
    return file
  }

  it.each([
    {
      given: 'a shots file that is not JSON',
      args: () => ['--shots', aShotsFile('[{ name: ')],
      message: 'is not JSON',
    },
    {
      given: 'a shots file with an unknown action',
      args: () => [
        '--shots',
        aShotsFile([{ name: 'home', route: '/', ready: ['expense-reports'], before: [{ hover: {} }] }]),
      ],
      message: 'an action is',
    },
    {
      given: 'a shots file with a name outside [a-z0-9-]+',
      args: () => ['--shots', aShotsFile([{ name: 'Home', route: '/', ready: ['expense-reports'] }])],
      message: 'a shot is named with',
    },
    {
      given: 'a shots file with no ready text',
      args: () => ['--shots', aShotsFile([{ name: 'home', route: '/', ready: [] }])],
      message: 'a shot waits for at least one text',
    },
    { given: '--shots without a file', args: () => ['--shots'], message: '--shots needs a value' },
    {
      given: '--shots followed by another flag',
      args: () => ['--shots', '--out', join(dir, 'out')],
      message: '--shots needs a value',
    },
  ])('exits non-zero with a message, given $given', async ({ args, message }) => {
    const result = await shoot(['--dry-run', ...args()])
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('✗ ')
    expect(result.stderr).toContain(message)
    expect(result.stdout).toBe('')
  })
})

describe.skipIf(skipsBrowserTests)('the shoot script', () => {
  it('writes the same PNGs on two runs, and exits zero', async () => {
    const [first, second] = [join(dir, 'first'), join(dir, 'second')]
    expect((await shoot(['--out', first])).status).toBe(0)
    expect((await shoot(['--out', second])).status).toBe(0)
    expect(readdirSync(first).sort()).toEqual([...SHOTS].sort())
    const differing = SHOTS.filter((name) => !readFileSync(join(second, name)).equals(readFileSync(join(first, name))))
    expect(differing).toEqual([])
  })

  it('leaves docs/assets/screenshots untouched in --dry-run mode, and writes to a temp folder', async () => {
    const committed = join(repo, 'docs', 'assets', 'screenshots')
    const before = SHOTS.map((name) => readFileSync(join(committed, name)))
    const mtimes = SHOTS.map((name) => statSync(join(committed, name)).mtimeMs)
    const result = await shoot(['--dry-run'])
    expect(result.status).toBe(0)
    expect(SHOTS.map((name) => readFileSync(join(committed, name)))).toEqual(before)
    expect(SHOTS.map((name) => statSync(join(committed, name)).mtimeMs)).toEqual(mtimes)
    expect(readdirSync(committed).sort()).toEqual([...SHOTS].sort())
    const lines = result.stdout.trim().split('\n')
    expect(lines).toHaveLength(SHOTS.length)
    expect(existsSync(dirname(lines[0]?.slice(2) ?? ''))).toBe(false)
    for (const [index, name] of SHOTS.entries()) {
      expect(lines[index]).toContain(`✓ ${join(tmpdir(), 'bernard-screenshots-')}`)
      expect(lines[index]).toMatch(new RegExp(`${name}$`))
    }
  })

  it('exits non-zero when the fixture lacks a file of its run', async () => {
    const copy = copyOfFixture()
    rmSync(join(copy, '20261104-091500', 'machines.json'))
    const result = await shoot(['--out', join(dir, 'out'), '--fixture', copy])
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('has no machines')
  })

  it('exits non-zero when a page never shows its content', async () => {
    const result = await shoot(['--out', join(dir, 'out'), '--dist', dist])
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('✗')
    expect(result.stderr).toMatch(/Timeout|waiting for/)
    expect(existsSync(join(dir, 'out', 'home.png'))).toBe(false)
  })

  it('exits non-zero when no viewer is built', async () => {
    rmSync(join(dist, 'index.html'))
    const result = await shoot(['--out', join(dir, 'out'), '--dist', dist])
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('no viewer built')
    expect(existsSync(join(dir, 'out', 'home.png'))).toBe(false)
  })

  it("writes the project shot with the fixture's four features on the page", async () => {
    const out = join(dir, 'out')
    const shots = () => [
      {
        name: 'project',
        route: '/project',
        ready: ['payroll-export'],
        before: async (page: Page) => {
          await page.getByRole('radio', { name: 'All' }).click()
          await page.getByText('leave-requests').first().waitFor()
          const features = page.getByRole('grid', { name: 'Features', exact: true })
          for (const feature of ['payroll-export', 'expense-reports', 'leave-requests', 'invoice-export']) {
            expect(await features.getByRole('row').filter({ hasText: feature }).count(), feature).toBe(1)
          }
        },
      },
    ]
    await shootPages({ fixture: FIXTURE, dist: REAL_DIST, out, shots })
    expect(existsSync(join(out, 'project.png'))).toBe(true)
  })

  it('shoots the queued shots on a fixture with a ticket and a launch queued for a slot', async () => {
    const out = join(dir, 'out')
    const shots = () => [
      { name: 'home', route: '/', ready: ['expense-reports'] },
      {
        name: 'run-queued',
        route: '/features/payroll-export',
        ready: ['implement : attend un slot, place 1'],
      },
      {
        name: 'launch-queued',
        route: '/launches/queued',
        ready: ['En file pour un slot de workspace, place 2 sur 3'],
      },
    ]
    await shootPages({ fixture: FIXTURE, dist: REAL_DIST, out, shots })
    for (const name of ['home', 'run-queued', 'launch-queued']) {
      expect(existsSync(join(out, `${name}.png`)), name).toBe(true)
    }
  }, 120_000)

  it('fails when a page answers a status that is not OK, and writes no PNG', async () => {
    const out = join(dir, 'out')
    const shots = () => [{ name: 'missing', route: '/docs/nowhere', ready: ['the page'] }]
    await expect(shootPages({ fixture: FIXTURE, dist, out, shots })).rejects.toThrow(
      '/docs/nowhere: the page answered 404',
    )
    expect(existsSync(join(out, 'missing.png'))).toBe(false)
  })

  it('fails when the page throws in the browser, and writes no PNG', async () => {
    writeFileSync(join(dist, 'index.html'), '<p>the page</p><script>throw new Error("boom in the page")</script>')
    const out = join(dir, 'out')
    const shots = () => [{ name: 'broken', route: '/', ready: ['the page'] }]
    await expect(shootPages({ fixture: FIXTURE, dist, out, shots })).rejects.toThrow('boom in the page')
    expect(existsSync(join(out, 'broken.png'))).toBe(false)
  })
})
