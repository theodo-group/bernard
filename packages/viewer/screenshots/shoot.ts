/// <reference path="./oxipng.d.ts" />
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { oxipngSync } from 'oxipng'
import { chromium } from 'playwright'
import type { Actions, Launch } from '#viewer/shared/actions.ts'
import { serveFixture } from './fixture-server.ts'
import { QUEUED_EVENTS, QUEUED_LAUNCH } from './queued.ts'
import { readShots, SHOT_LAUNCH_ID, type Shot, toShots } from './shots.ts'

const repo = resolve(import.meta.dirname, '..', '..', '..')

const VIEWPORT = { width: 1280, height: 800 }
const SCALE = 1
// Warning: the pages read this clock, so a run's durations and "ago" labels never drift between two runs.
const NOW = new Date('2026-11-04T10:05:00Z')

// Warning: a shot named `*-queued` is served the queued state: a ticket and a launch queued for a workspace slot, which no declared shot can carry.
const QUEUED_SUFFIX = '-queued'

export const SHOT_LAUNCH: Launch = {
  id: SHOT_LAUNCH_ID,
  command: 'run',
  feature: 'payroll-export',
  state: 'failed',
  at: { checking: '2026-11-04T10:00:00.000Z', failed: '2026-11-04T10:00:03.000Z' },
  code: 1,
  log: ['checking the feature', 'the pipeline refused to start'],
}

const SHOT_TRACKER_ISSUES = async () => ({ issues: [{ key: '#101', title: 'Rate the VAT' }], partial: true })

const EARLIER_RUN = '20261103-141000'
// Warning: the page draws a trace as it reads it, so a shot waits for the run before it and for its last line, not for the first step.
const WHOLE_RUN = ['Resumes', 'ticket-02: human-review']

export const docShots = ({ run, feature }: { run: string; feature: string }): Shot[] => [
  { name: 'home', route: '/', ready: ['expense-reports'] },
  { name: 'run', route: `/features/${feature}`, ready: WHOLE_RUN },
  {
    name: 'session',
    route: `/features/${feature}?attempt=${run}/ticket-02/implement-1`,
    ready: [...WHOLE_RUN, 'Done: the change follows the plan and its tests pass.'],
  },
  {
    name: 'handoff',
    route: `/features/${feature}?attempt=${run}/ticket-02/implement-1`,
    ready: WHOLE_RUN,
    before: async (page) => {
      await page.getByRole('tab', { name: 'Handoff' }).click()
      await page.getByRole('table', { name: 'criteria' }).waitFor()
    },
  },
  {
    name: 'select',
    route: `/features/${feature}`,
    ready: WHOLE_RUN,
    // Warning: the trigger passes through a tinted press state after the click, so the shot waits until the listbox is open and every animation has settled.
    before: async (page) => {
      await page.getByRole('button', { name: /Run/ }).click()
      await page.getByRole('listbox').waitFor()
      await page.waitForFunction('document.getAnimations().length === 0')
      await page.evaluate(
        'new Promise((settled) => requestAnimationFrame(() => requestAnimationFrame(() => settled(true))))',
      )
    },
  },
  {
    name: 'earlier',
    route: `/features/${feature}?run=${EARLIER_RUN}`,
    ready: ['The run stopped without delivering the feature'],
  },
  {
    name: 'project',
    route: '/project',
    ready: ['payroll-export'],
    // Warning: the bars grow in once the payload lands, so the shot waits until every animation has settled.
    before: async (page) => {
      await page.getByRole('radio', { name: 'All' }).click()
      await page.getByText('leave-requests').first().waitFor()
      await page.getByRole('region', { name: 'Cost by step' }).waitFor()
      await page.waitForFunction('document.getAnimations().length === 0')
    },
  },
]

export function shotsOf(file: string | undefined) {
  if (file === undefined) {
    return docShots
  }
  const declared = readShots(file)
  return (served: { run: string; feature: string }) => toShots(declared, served)
}

export async function shoot(options: {
  fixture: string
  dist: string
  out: string
  shots?: (served: { run: string; feature: string }) => Shot[]
  launches?: Launch[]
  actions?: Partial<Actions>
}) {
  const { shots = docShots, ...served } = options
  mkdirSync(options.out, { recursive: true })
  for (const queued of [false, true]) {
    await shootServed({ ...served, shots, queued })
  }
}

async function shootServed(options: {
  fixture: string
  dist: string
  out: string
  shots: (served: { run: string; feature: string }) => Shot[]
  launches?: Launch[]
  actions?: Partial<Actions>
  queued: boolean
}) {
  const { fixture, dist, out, shots, launches, actions, queued } = options
  const { url, run, feature, close } = await serveFixture({
    source: fixture,
    dist,
    ...(launches && { launches }),
    ...(actions && { actions }),
    ...(queued && { running: true, events: QUEUED_EVENTS, launches: [QUEUED_LAUNCH] }),
  })
  const mine = shots({ run, feature }).filter((shot) => shot.name.endsWith(QUEUED_SUFFIX) === queued)
  if (mine.length === 0) {
    close()
    return
  }
  // Warning: a partial repaint antialiases a rounded corner one level off a full one, and which one Chromium makes varies between two runs, so the shots take full ones only.
  const browser = await chromium.launch({ args: ['--disable-partial-raster'] }).catch((error: unknown) => {
    close()
    throw error
  })
  try {
    const context = await browser.newContext({
      viewport: VIEWPORT,
      deviceScaleFactor: SCALE,
      colorScheme: 'light',
      reducedMotion: 'reduce',
      locale: 'en-US',
      timezoneId: 'UTC',
    })
    const page = await context.newPage()
    await page.clock.setFixedTime(NOW)
    const errors: Error[] = []
    page.on('pageerror', (error) => errors.push(error))
    for (const { name, route, ready, before } of mine) {
      const response = await page.goto(`${url}${route}`)
      if (!response?.ok()) {
        throw new Error(`${route}: the page answered ${response?.status() ?? 'nothing'}`)
      }
      for (const text of ready) {
        await page.getByText(text).first().waitFor()
      }
      if (errors[0]) {
        throw errors[0]
      }
      await before?.(page)
      const file = join(out, `${name}.png`)
      await page.screenshot({ path: file, animations: 'disabled' })
      oxipngSync(['-o', '4', '--strip', 'all', '--quiet', file])
      process.stdout.write(`✓ ${file}\n`)
    }
  } finally {
    await browser.close()
    close()
  }
}

if (import.meta.main) {
  const argument = (flag: string) => {
    const at = process.argv.indexOf(flag)
    if (at === -1) {
      return undefined
    }
    const value = process.argv[at + 1]
    if (value === undefined || value.startsWith('--')) {
      throw new Error(`${flag} needs a value`)
    }
    return value
  }
  const dryRun = process.argv.includes('--dry-run')
  let temp: string | undefined
  try {
    const fixture = resolve(argument('--fixture') ?? join(repo, 'fixtures', 'viewer-run'))
    const dist = resolve(argument('--dist') ?? join(repo, 'dist', 'viewer'))
    const asked = argument('--out')
    const declared = argument('--shots')
    const shots = shotsOf(declared === undefined ? undefined : resolve(declared))
    temp = dryRun ? mkdtempSync(join(tmpdir(), 'bernard-screenshots-')) : undefined
    const out = temp ?? resolve(asked ?? join(repo, 'docs', 'assets', 'screenshots'))
    await shoot({
      fixture,
      dist,
      out,
      shots,
      ...(declared !== undefined && { launches: [SHOT_LAUNCH], actions: { trackerIssues: SHOT_TRACKER_ISSUES } }),
    })
  } catch (error) {
    process.stderr.write(`✗ ${error instanceof Error ? error.message : String(error)}\n`)
    process.exitCode = 1
  } finally {
    if (temp !== undefined) {
      rmSync(temp, { recursive: true, force: true })
    }
  }
}
