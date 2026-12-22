import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { jsonlTelemetry } from '@bernard/telemetry/jsonl'
import { type Browser, chromium, type Page } from 'playwright'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { freePort, serveFixture } from '../screenshots/fixture-server.ts'
import { serveViewer } from '../server/serve.ts'
import type { Actions } from '../shared/actions.ts'

const repo = join(import.meta.dirname, '..', '..', '..')
const FIXTURE = join(repo, 'fixtures', 'viewer-run')
const DIST = join(repo, 'dist', 'viewer')
const EARLIER = '20261103-141000'
const LATER = '20261104-091500'
const TIMEOUT_MS = 15_000

const canShoot = await chromium
  .launch()
  .then((browser) => browser.close().then(() => existsSync(join(DIST, 'index.html'))))
  .catch(() => false)

let dir: string
let browser: Browser | undefined
let close: (() => void) | undefined

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'bernard-home-page-'))
})

afterEach(async () => {
  await browser?.close()
  browser = undefined
  close?.()
  close = undefined
  rmSync(dir, { recursive: true, force: true })
})

function startedByAliceThenBob() {
  const copy = join(dir, 'fixture')
  cpSync(FIXTURE, copy, { recursive: true })
  for (const [run, startedBy] of [
    [EARLIER, 'Alice'],
    [LATER, 'Bob'],
  ] as const) {
    const file = join(copy, run, 'run.json')
    writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, 'utf8')), startedBy }))
  }
  return copy
}

async function openPage(url: string): Promise<Page> {
  browser = await chromium.launch()
  const page = await browser.newPage({ locale: 'en-US', timezoneId: 'UTC' })
  await page.goto(url)
  return page
}

async function open(
  path: string,
  { user, actions }: { user?: string; actions?: Partial<Actions> } = {},
): Promise<Page> {
  const served = await serveFixture({
    source: startedByAliceThenBob(),
    dist: DIST,
    ...(user && { user }),
    ...(actions && { actions }),
  })
  close = served.close
  const page = await openPage(`${served.url}${path}`)
  await page.getByLabel('Lancé par', { exact: true }).waitFor({ timeout: TIMEOUT_MS })
  return page
}

const recentRow = (page: Page, feature: string) =>
  page.getByRole('table', { name: 'Features', exact: true }).getByRole('row').filter({ hasText: feature })
const liveCard = (page: Page) => page.getByRole('link', { name: 'payroll-export', exact: true })
const mine = (page: Page) => page.getByRole('radio', { name: 'Mes runs' })

// biome-ignore lint/style/noProcessEnv: the screenshots workflow sets it so a missing Chromium fails instead of skipping
describe.skipIf(!canShoot && !process.env.REQUIRE_CHROMIUM)('who started the runs, on the home page', () => {
  it('names everyone who ran a feature on its row, first first, and inconnu on a live run that names no one', async () => {
    const page = await open('/')
    await recentRow(page, 'expense-reports').waitFor({ timeout: TIMEOUT_MS })
    const cells = await recentRow(page, 'expense-reports').getByRole('cell').allInnerTexts()
    expect(cells[0]).toBe('Alice, Bob')
    await liveCard(page).waitFor({ timeout: TIMEOUT_MS })
    expect(await page.getByText('par inconnu').count()).toBe(1)
  }, 60_000)

  it('lists in Lancé par each name once, sorted, with no entry for a run that names no one', async () => {
    const page = await open('/')
    const options = await page.getByLabel('Lancé par', { exact: true }).locator('option').allInnerTexts()
    expect(options).toEqual(['Tout le monde', 'Alice', 'Bob'])
  }, 60_000)

  it('keeps under Mes runs the features the viewer’s user ran, live ones included, and drops a run that names no one', async () => {
    const page = await open('/', { user: 'Bob' })
    await liveCard(page).waitFor({ timeout: TIMEOUT_MS })
    await mine(page).click()
    await page.waitForURL(/mine=true/)
    await liveCard(page).waitFor({ state: 'detached', timeout: TIMEOUT_MS })
    expect(await recentRow(page, 'expense-reports').count()).toBe(1)
  }, 60_000)

  it('keeps for a name picked in Lancé par the features that person ran', async () => {
    const page = await open('/')
    await liveCard(page).waitFor({ timeout: TIMEOUT_MS })
    await page.getByLabel('Lancé par', { exact: true }).selectOption('Alice')
    await page.waitForURL(/by=Alice/)
    await liveCard(page).waitFor({ state: 'detached', timeout: TIMEOUT_MS })
    expect(await recentRow(page, 'expense-reports').count()).toBe(1)
  }, 60_000)

  it('says no run matches when the filter keeps nothing, not that there is no run', async () => {
    const page = await open('/?mine=true', { user: 'Carol' })
    await page.getByText('Aucun run pour ce filtre.').waitFor({ timeout: TIMEOUT_MS })
    expect(await page.getByText('Aucun run pour l’instant').count()).toBe(0)
    expect(await page.getByRole('table', { name: 'Features', exact: true }).count()).toBe(0)
  }, 60_000)

  it('keeps showing the launch card of a run asked, when the filter keeps no feature', async () => {
    const page = await open('/?mine=true', {
      user: 'Carol',
      actions: { run: () => new Promise(() => {}) },
    })
    await page.getByRole('textbox', { name: 'Feature' }).fill('invoices', { timeout: TIMEOUT_MS })
    await page.getByRole('button', { name: 'Lancer' }).click({ timeout: TIMEOUT_MS })
    await page.getByRole('link', { name: 'invoices', exact: true }).waitFor({ timeout: TIMEOUT_MS })
    expect(await page.getByText('Aucun run pour ce filtre.').count()).toBe(0)
  }, 60_000)

  it('shows the name of the link in Lancé par though nobody with it started a run, so Tout le monde clears it', async () => {
    const page = await open('/?by=Carol')
    const select = page.getByLabel('Lancé par', { exact: true })
    expect(await select.inputValue()).toBe('Carol')
    await select.selectOption('')
    await page.waitForURL((url) => !url.search.includes('by='))
  }, 60_000)

  it('hides Mes runs when the viewer has no user, and keeps Lancé par', async () => {
    const page = await open('/')
    expect(await page.getByRole('radio', { name: 'Tous' }).count()).toBe(0)
    expect(await mine(page).count()).toBe(0)
    expect(await page.getByLabel('Lancé par', { exact: true }).isVisible()).toBe(true)
  }, 60_000)

  it('shows Tous picked by default when the viewer has a user', async () => {
    const page = await open('/', { user: 'Bob' })
    await mine(page).waitFor({ timeout: TIMEOUT_MS })
    expect(await page.getByRole('radio', { name: 'Tous' }).isChecked()).toBe(true)
    expect(await mine(page).isChecked()).toBe(false)
  }, 60_000)

  it('shows Aucun run with no run at all, whatever the filter', async () => {
    const served = await serveViewer({
      telemetry: jsonlTelemetry(join(dir, 'runs')),
      dist: DIST,
      docs: join(DIST, 'no-docs'),
      user: 'Bob',
      port: await freePort(),
      warn: () => {},
    })
    close = served.close
    const page = await openPage(`${served.url}/?mine=true`)
    await page.getByText('Aucun run pour l’instant').waitFor({ timeout: TIMEOUT_MS })
    expect(await page.getByText('Aucun run pour ce filtre.').count()).toBe(0)
  }, 60_000)
})
