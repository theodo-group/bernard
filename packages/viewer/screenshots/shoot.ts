/// <reference path="./oxipng.d.ts" />
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { oxipngSync } from 'oxipng'
import { chromium, type Page } from 'playwright'
import { serveFixture } from './fixture-server.ts'

const repo = resolve(import.meta.dirname, '..', '..', '..')

const VIEWPORT = { width: 1280, height: 800 }
const SCALE = 1
// Warning: the pages read this clock, so a run's durations and "ago" labels never drift between two runs.
const NOW = new Date('2026-11-04T10:05:00Z')
const TIMEOUT_MS = 15_000

type Shot = { name: string; path: string; ready: string[]; before?: (page: Page) => Promise<void> }

const EARLIER_RUN = '20261103-141000'
// Warning: the page draws a trace as it reads it, so a shot waits for the run before it and for its last line, not for the first step.
const WHOLE_RUN = ['Reprises', 'ticket-02: human-review']

const docShots = ({ run, feature }: { run: string; feature: string }): Shot[] => [
  { name: 'home', path: '/', ready: ['expense-reports'] },
  { name: 'run', path: `/features/${feature}`, ready: WHOLE_RUN },
  {
    name: 'session',
    path: `/features/${feature}?attempt=${run}/ticket-02/implement-1`,
    ready: [...WHOLE_RUN, 'Done: the change follows the plan and its tests pass.'],
  },
  {
    name: 'handoff',
    path: `/features/${feature}?attempt=${run}/ticket-02/implement-1`,
    ready: WHOLE_RUN,
    before: async (page) => {
      await page.getByRole('tab', { name: 'Handoff' }).click()
      await page.getByRole('table', { name: 'criteria' }).waitFor()
    },
  },
  {
    name: 'select',
    path: `/features/${feature}`,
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
    path: `/features/${feature}?run=${EARLIER_RUN}`,
    ready: ['Le run s’est arrêté sans livrer la feature'],
  },
  {
    name: 'project',
    path: '/project',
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

export async function shoot(options: {
  fixture: string
  dist: string
  out: string
  shots?: (served: { run: string; feature: string }) => Shot[]
}) {
  const { fixture, dist, out, shots = docShots } = options
  const { url, run, feature, close } = await serveFixture({ source: fixture, dist })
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
    mkdirSync(out, { recursive: true })
    for (const { name, path, ready, before } of shots({ run, feature })) {
      const response = await page.goto(`${url}${path}`)
      if (!response?.ok()) {
        throw new Error(`${path}: the page answered ${response?.status() ?? 'nothing'}`)
      }
      for (const text of ready) {
        await page.getByText(text).first().waitFor({ timeout: TIMEOUT_MS })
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
    return at === -1 ? undefined : process.argv[at + 1]
  }
  const fixture = resolve(argument('--fixture') ?? join(repo, 'fixtures', 'viewer-run'))
  const dist = resolve(argument('--dist') ?? join(repo, 'dist', 'viewer'))
  const asked = argument('--out')
  const dryRun = process.argv.includes('--dry-run')
  const out = dryRun
    ? mkdtempSync(join(tmpdir(), 'bernard-screenshots-'))
    : resolve(asked ?? join(repo, 'docs', 'assets', 'screenshots'))
  try {
    await shoot({ fixture, dist, out })
  } catch (error) {
    process.stderr.write(`✗ ${error instanceof Error ? error.message : String(error)}\n`)
    process.exitCode = 1
  } finally {
    if (dryRun) {
      rmSync(out, { recursive: true, force: true })
    }
  }
}
