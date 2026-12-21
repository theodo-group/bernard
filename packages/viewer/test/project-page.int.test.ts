import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { type Browser, chromium, type Page } from 'playwright'
import { afterEach, describe, expect, it } from 'vitest'
import { serveFixture } from '../screenshots/fixture-server.ts'

const repo = join(import.meta.dirname, '..', '..', '..')
const FIXTURE = join(repo, 'fixtures', 'viewer-run')
const DIST = join(repo, 'dist', 'viewer')
const TIMEOUT_MS = 15_000

const canShoot = await chromium
  .launch()
  .then((browser) => browser.close().then(() => existsSync(join(DIST, 'index.html'))))
  .catch(() => false)

let browser: Browser | undefined
let close: (() => void) | undefined

afterEach(async () => {
  await browser?.close()
  browser = undefined
  close?.()
  close = undefined
})

async function open(
  path: string,
  {
    timezoneId = 'UTC',
    beforeLoad,
    now,
  }: { timezoneId?: string; beforeLoad?: (projectFile: string) => void; now?: Date } = {},
): Promise<{ page: Page; projectFile: string; projectRequests: () => number; projectQueries: () => string[] }> {
  const served = await serveFixture({ source: FIXTURE, dist: DIST })
  close = served.close
  const projectFile = join(served.fixture, 'project', 'project.json')
  beforeLoad?.(projectFile)
  browser = await chromium.launch()
  const page = await browser.newPage({ locale: 'en-US', timezoneId })
  const queries: string[] = []
  page.on('request', (request) => {
    const url = new URL(request.url())
    if (url.pathname === '/api/project') {
      url.searchParams.delete('reading')
      queries.push(url.searchParams.toString())
    }
  })
  await page.clock.install(now && { time: now })
  await page.goto(`${served.url}${path}`)
  return { page, projectFile, projectRequests: () => queries.length, projectQueries: () => queries }
}

/** The project page with the fixture's features of every date, its requests counted from there. */
async function openAll(path: string, options: Parameters<typeof open>[1] = {}) {
  const opened = await open(path, options)
  await expect.poll(opened.projectRequests, { timeout: TIMEOUT_MS }).toBe(1)
  opened.projectQueries().length = 0
  await pickAll(opened.page)
  return opened
}

const pickAll = (page: Page) => page.getByRole('radio', { name: 'All' }).click({ timeout: TIMEOUT_MS })

const statValue = (page: Page, label: string) =>
  page.locator('dl[aria-label="Totals"] > div', { hasText: label }).first().locator('dd').first().innerText()

const statDetail = (page: Page, label: string) =>
  page.locator('dl[aria-label="Totals"] > div', { hasText: label }).first().locator('dd').nth(1).innerText()

const grid = (page: Page, table: string) => page.getByRole('grid', { name: table, exact: true })

async function rowsOf(page: Page, table: string): Promise<string[]> {
  const texts = await grid(page, table)
    .getByRole('row')
    .evaluateAll((all) =>
      all.map((row) => [...row.querySelectorAll('th, td')].map((cell) => cell.textContent?.trim()).join(' | ')),
    )
  return texts.slice(1)
}

const waitForRows = (page: Page, { table, count }: { table: string; count: number }) =>
  expect.poll(async () => (await rowsOf(page, table)).length, { timeout: TIMEOUT_MS }).toBe(count)

const tab = (page: Page, name: string) =>
  page.getByRole('tablist', { name: 'Project views' }).getByRole('tab', { name, exact: true })

const region = (page: Page, name: string) => page.getByRole('region', { name, exact: true })

const textOf = async (page: Page, name: string) => (await region(page, name).innerText()).replace(/\s+/g, ' ')

describe.skipIf(!canShoot)('the project page', () => {
  it('lists the runs on / and navigates to the project page and back through the nav', async () => {
    const { page } = await open('/')
    const nav = page.getByRole('navigation', { name: 'Main' })
    await page.getByText('expense-reports').first().waitFor({ timeout: TIMEOUT_MS })
    await nav.getByRole('link', { name: 'Project' }).click()
    await page.waitForURL(/\/project$/)
    await pickAll(page)
    await waitForRows(page, { table: 'Features', count: 13 })
    expect(await nav.getByRole('link', { name: 'Project' }).getAttribute('aria-current')).toBe('page')
    expect(await nav.getByRole('link', { name: 'Features' }).getAttribute('aria-current')).toBeNull()
    await nav.getByRole('link', { name: 'Features' }).click()
    await page.waitForURL((url) => url.pathname === '/')
    await page.getByText('expense-reports').first().waitFor({ timeout: TIMEOUT_MS })
    expect(await nav.getByRole('link', { name: 'Features' }).getAttribute('aria-current')).toBe('page')
  })

  it('lists a feature whose records are read only in part on /, with its summary and a disabled name', async () => {
    const { page } = await open('/')
    const table = page.getByRole('table', { name: 'Anciennes features' })
    await table.waitFor({ timeout: TIMEOUT_MS })
    expect(await table.locator('tbody tr').count()).toBe(1)
    expect(await table.locator('tbody tr').locator('th, td').allInnerTexts()).toEqual([
      expect.stringMatching(/^Legacy billing\s*old-billing$/),
      '2',
      '3 / 3',
      'livré',
      expect.stringMatching(/\S/),
    ])
    expect(await table.getByRole('button', { name: 'Legacy billing' }).isDisabled()).toBe(true)
    expect(await table.getByRole('link').count()).toBe(0)
  })

  it('opens each tab at its own path, the overview first with the features table, the pipeline flow on the Steps tab', async () => {
    const { page } = await openAll('/project')
    await waitForRows(page, { table: 'Features', count: 13 })
    expect(await tab(page, 'Overview').getAttribute('aria-selected')).toBe('true')
    expect(await page.getByRole('region', { name: 'Configuration' }).count()).toBe(0)
    expect(await region(page, 'Pipeline flow').count()).toBe(0)
    expect(await tab(page, 'Features').count()).toBe(0)
    await tab(page, 'Steps').click()
    await page.waitForURL(/\/project\/steps$/)
    await waitForRows(page, { table: 'Steps profile', count: 4 })
    await region(page, 'Pipeline flow').waitFor({ timeout: TIMEOUT_MS })
    await tab(page, 'Configuration').click()
    await page.waitForURL(/\/project\/config$/)
    await region(page, 'Configuration').waitFor({ timeout: TIMEOUT_MS })
    expect(await page.getByLabel('State', { exact: true }).count()).toBe(0)
  })

  it('shows the totals as cards, USD and AI credits side by side, the time spent as the mean of the timed runs', async () => {
    const { page } = await openAll('/project')
    await waitForRows(page, { table: 'Features', count: 13 })
    expect(await statValue(page, 'Tickets')).toBe('33 / 37')
    expect(await statDetail(page, 'Tickets')).toBe('89 % of the tickets delivered')
    expect(await statValue(page, 'Human interventions')).toBe('7 / 13')
    expect(await statDetail(page, 'Human interventions')).toBe('54 % of the features needed a human, 10 interventions')
    expect(await statValue(page, 'Cost (USD)')).toBe('$17.25')
    expect(await statDetail(page, 'Cost (USD)')).toBe(
      '80.00 AIC · 570k tok in, 120k tok out · 12 runs recorded no usage',
    )
    expect(await statValue(page, 'Mean time a run')).toBe('4 min 16')
    expect(await statDetail(page, 'Mean time a run')).toBe('Over the 68 timed of 80 runs, 4 h 50 in total')
    expect(await page.locator('dl[aria-label="Totals"] > div').count()).toBe(5)
  })

  it("draws the default pipeline's flow on the Steps tab, each step with its runs, median time and outcome bar, and another pipeline once picked", async () => {
    const { page } = await openAll('/project/steps')
    const flow = region(page, 'Pipeline flow')
    await flow.waitFor({ timeout: TIMEOUT_MS })
    const node = (step: string) => flow.locator(`[data-step="${step}"]`)
    expect(
      await flow.locator('[data-step]').evaluateAll((all) => all.map((one) => one.getAttribute('data-step'))),
    ).toEqual(['research', 'spec', 'spec-review', 'plan', 'tickets', 'implement', 'validate', 'checks'])
    expect((await node('implement').innerText()).replace(/\s+/g, ' ')).toBe(
      'implement deep · high 12 runs median 4 min 00 ✓ 75 % ↻ 15 % ✗ 10 %',
    )
    expect(
      await node('implement')
        .getByRole('img', { name: '75 % passed first time, 15 % passed after a retry, 10 % not passed' })
        .count(),
    ).toBe(1)
    expect((await node('research').innerText()).replace(/\s+/g, ' ')).toBe('research no runs')
    await flow.getByRole('radio', { name: 'quick' }).click()
    await expect
      .poll(() => flow.locator('[data-step]').evaluateAll((all) => all.map((one) => one.getAttribute('data-step'))))
      .toEqual(['tickets'])
    expect((await flow.innerText()).replace(/\s+/g, ' ')).toContain('ticket once per ticket no steps')
  })

  it('compares the cost of the steps in one unit at a time, never converted, and the time each step took', async () => {
    const { page } = await openAll('/project')
    await region(page, 'Cost by step').waitFor({ timeout: TIMEOUT_MS })
    expect(await textOf(page, 'Cost by step')).toContain('implement $9.50 validate $2.00')
    await region(page, 'Cost by step').getByRole('radio', { name: 'AI credits' }).click()
    await expect.poll(() => textOf(page, 'Cost by step')).toContain('implement 30.00 AIC spec 12.00 AIC')
    expect(await textOf(page, 'Time by step')).toContain('implement 1 h 00 validate 20 min 00')
  })

  it('shows the per-step profile with its median time, outcome, human interventions and models on the Steps tab, the outcome legend above', async () => {
    const { page } = await openAll('/project/steps')
    await waitForRows(page, { table: 'Steps profile', count: 4 })
    expect(await rowsOf(page, 'Steps profile')).toEqual([
      'implement | 12 | 4 min 00 | 420k tok | 90k tok | $9.50 | 30.00 AIC | ✓ 75 %↻ 15 %✗ 10 % | 4 | claude-opus-5-5',
      'validate | 8 | 2 min 00 | 150k tok | 30k tok | $2.00 | – | ✓ 50 %↻ 25 %✗ 25 % | 2 | claude-sonnet-5-5',
      'spec | 3 | – | – | – | – | 12.00 AIC | ✓ 100 %↻ 0 %✗ 0 % | 1 | –',
      'checks | 5 | – | – | – | – | – | ✓ 80 %↻ 10 %✗ 10 % | 1 | –',
    ])
    const legend = await page.getByRole('list', { name: 'Outcome legend' }).getByRole('listitem').allInnerTexts()
    expect(legend.map((text) => text.replace(/\s+/g, ' '))).toEqual([
      '✓ passed first time',
      '↻ passed after a retry',
      '✗ not passed',
    ])
    expect(await region(page, 'Duration spread').count()).toBe(0)
  })

  it('shows the per-feature table with its human interventions, – for neither cost, and the features left out folded, one cost column for USD and AI credits side by side', async () => {
    const { page } = await openAll('/project')
    await waitForRows(page, { table: 'Features', count: 13 })
    const features = await rowsOf(page, 'Features')
    expect(features[0]).toMatch(/^payroll-export \| in progress \| .* \| 7 \| 1 · answers \| .* \| –$/)
    expect(features[1]).toMatch(/^expense-reports \| blocked \| .* \| 9 \| 2 · changes requested, block \| /)
    expect(features[2]).toMatch(/^leave-requests \| done \| .* \| 3 \/ 3 \| 6 \| – \| 30 min 00 \| 42.00 AIC$/)
    expect(features[3]).toMatch(/^invoice-export \| done \| .* \| 2 \/ 2 \| 5 \| 1 · allowance \| 20 min 00 \| \$1.75$/)
    expect(features.map((row) => row.split(' | ')[0])).toEqual([
      'payroll-export',
      'expense-reports',
      'leave-requests',
      'invoice-export',
      'time-off-balance',
      'currency-switch',
      'notifications',
      'csv-import',
      'user-roles',
      'audit-log',
      'tax-rates',
      'onboarding-flow',
      'old-billing',
    ])
    expect(features[9]).toMatch(/^audit-log \| done \| .* \| 10 min 00 \| \$0.80 · 5.00 AIC$/)
    expect(features[12]).toMatch(/^old-billing \| done \| .* \| 3 \/ 3 \| 12 \| – \| – \| –$/)
    expect(await grid(page, 'Features left out').isVisible()).toBe(false)
    await page.getByText('1 feature left out: their records could not be read').click()
    expect(await rowsOf(page, 'Features left out')).toEqual(['broken-import | its records do not parse'])
  })

  it('shows the first-pass rate as the share of the tickets delivered with no one stepping in, and its counts', async () => {
    const { page } = await openAll('/project')
    await waitForRows(page, { table: 'Features', count: 13 })
    expect(await statValue(page, 'First-pass rate')).toBe('83 %')
    expect(await statDetail(page, 'First-pass rate')).toBe('25 of 30 tickets delivered with no one stepping in')
  })

  it('lists each human intervention on a row of its own, the latest first, with a column per property', async () => {
    const { page } = await openAll('/project')
    await waitForRows(page, { table: 'Interventions', count: 10 })
    expect(await grid(page, 'Interventions').getByRole('columnheader').allInnerTexts()).toEqual([
      'Date (UTC)',
      'Intervention',
      'Step',
      'Ticket',
      'Feature',
      'Tracker key',
      'Title',
      'Factory version',
    ])
    expect(await rowsOf(page, 'Interventions')).toEqual([
      '2026-11-03 09:00 | block | implement | 02 | expense-reports | EXP-7 | File expense reports | 0.2.0 e4f5a6b',
      '2026-11-02 15:00 | answers | spec | – | payroll-export | PAY-14 | Export the payroll | 0.2.0 e4f5a6b',
      '2026-10-31 11:00 | changes requested | validate | 01 | expense-reports | EXP-7 | File expense reports | 0.2.0 e4f5a6b',
      '2026-10-21 14:00 | allowance | implement | 02 | invoice-export | INV-21 | Export the invoices | 0.1.0 a1b2c3d',
      '2026-10-11 09:00 | retry | unknown | 02 | time-off-balance | LEAVE-1 | Show the time-off balance | 0.1.0 a1b2c3d',
      '2026-10-10 09:00 | block | implement | 02 | time-off-balance | LEAVE-1 | Show the time-off balance | 0.1.0 a1b2c3d',
      '2026-09-25 14:00 | answers | unknown | – | notifications | – | – | unknown',
      '2026-09-18 10:00 | retry | implement | 03 | user-roles | – | – | unknown',
      '2026-09-17 10:00 | changes requested | validate | 03 | user-roles | – | – | unknown',
      '2026-09-07 10:00 | retry | checks | 02 | tax-rates | – | – | unknown',
    ])
    await page.getByLabel('Step', { exact: true }).selectOption('validate')
    await waitForRows(page, { table: 'Interventions', count: 2 })
  })

  it('states that the figures count only the human interventions the records hold', async () => {
    const { page } = await openAll('/project')
    await waitForRows(page, { table: 'Features', count: 13 })
    expect(await textOf(page, 'Human interventions')).toContain(
      'These figures count only the human interventions the records hold',
    )
  })

  it('draws the human interventions per week, and per month once picked', async () => {
    const { page } = await openAll('/project')
    const trend = region(page, 'Interventions over time')
    await trend.waitFor({ timeout: TIMEOUT_MS })
    expect(await textOf(page, 'Interventions over time')).toContain(
      '1 2026-W37 2 2026-W38 1 2026-W39 2 2026-W41 1 2026-W43 1 2026-W44 2 2026-W45',
    )
    await trend.getByRole('radio', { name: 'Month' }).click()
    await expect.poll(() => textOf(page, 'Interventions over time')).toContain('4 2026-09 4 2026-10 2 2026-11')
  })

  it('asks the server again for the step and the use case the filters keep', async () => {
    const { page, projectQueries } = await openAll('/project')
    await waitForRows(page, { table: 'Features', count: 13 })
    await page.getByLabel('Step', { exact: true }).selectOption('implement')
    await expect.poll(() => projectQueries().at(-1)).toBe('step=implement')
    await expect
      .poll(() => textOf(page, 'Interventions over time'))
      .toContain('1 2026-W38 1 2026-W41 1 2026-W43 1 2026-W45')
    await page.getByLabel('Use case', { exact: true }).selectOption({ label: 'EXP-7 File expense reports' })
    await waitForRows(page, { table: 'Features', count: 1 })
    expect(projectQueries().at(-1)).toBe('feature=expense-reports&step=implement')
    await expect.poll(() => textOf(page, 'Interventions over time')).toContain('1 2026-W45')
    expect(await textOf(page, 'Interventions over time')).not.toContain('2026-W38')
    expect(await page.getByLabel('Use case', { exact: true }).locator('option').allInnerTexts()).toEqual([
      'all',
      'EXP-7 File expense reports',
    ])
    await page.getByLabel('Use case', { exact: true }).selectOption('all')
    await waitForRows(page, { table: 'Features', count: 13 })
    await page.getByLabel('Step', { exact: true }).selectOption('all')
    await expect.poll(() => textOf(page, 'Interventions over time')).toContain('2026-W39')
  })

  it('falls back to the latest factory version when the filters drop the version picked', async () => {
    const { page } = await openAll('/project')
    await waitForRows(page, { table: 'Before and after the version', count: 5 })
    await page.getByLabel('Factory version', { exact: true }).selectOption('0.1.0 a1b2c3d')
    await expect
      .poll(() => grid(page, 'Before and after the version').getByRole('columnheader').allInnerTexts())
      .toEqual(['Figure', 'Before · unknown', 'After · 0.1.0 a1b2c3d'])
    await page.getByLabel('Use case', { exact: true }).selectOption({ label: 'EXP-7 File expense reports' })
    await expect
      .poll(() => grid(page, 'Before and after the version').getByRole('columnheader').allInnerTexts())
      .toEqual(['Figure', 'Before · –', 'After · 0.2.0 e4f5a6b'])
    expect(await page.getByLabel('Factory version', { exact: true }).inputValue()).toBe('0.2.0 e4f5a6b')
  })

  it('shows the latest factory version beside the one before it, and another version once chosen', async () => {
    const { page } = await openAll('/project')
    await waitForRows(page, { table: 'Before and after the version', count: 5 })
    expect(await grid(page, 'Before and after the version').getByRole('columnheader').allInnerTexts()).toEqual([
      'Figure',
      'Before · 0.1.0 a1b2c3d',
      'After · 0.2.0 e4f5a6b',
    ])
    expect(await rowsOf(page, 'Before and after the version')).toEqual([
      'Interventions | 3 | 3',
      'Features | 2 | 3',
      'Tickets | 5 | 13',
      'First-pass rate | 60 % · 3 of 5 tickets delivered with no one stepping in | 89 % · 8 of 9 tickets delivered with no one stepping in',
      'First run | 2026-10-08 | 2026-10-25',
    ])
    await page.getByLabel('Factory version', { exact: true }).selectOption('0.1.0 a1b2c3d')
    await expect
      .poll(() => grid(page, 'Before and after the version').getByRole('columnheader').allInnerTexts())
      .toEqual(['Figure', 'Before · unknown', 'After · 0.1.0 a1b2c3d'])
    await page.getByLabel('Factory version', { exact: true }).selectOption('unknown')
    await expect
      .poll(() => rowsOf(page, 'Before and after the version'))
      .toEqual([
        'Interventions | – | 4',
        'Features | – | 7',
        'Tickets | – | 16',
        'First-pass rate | – | 88 % · 14 of 16 tickets delivered with no one stepping in',
        'First run | – | 2026-09-01',
      ])
  })

  it('lands on the feature page when a feature row is clicked', async () => {
    const { page } = await openAll('/project')
    await waitForRows(page, { table: 'Features', count: 13 })
    await grid(page, 'Features').getByRole('row').filter({ hasText: 'expense-reports' }).click()
    await page.waitForURL(/\/features\/expense-reports$/)
  })

  it('shows the adapters with their logos, then the picked pipeline: its upstream, its graphs drawn with each step marked by its kind, then its steps', async () => {
    const { page } = await open('/project/config')
    const config = region(page, 'Configuration')
    await page.locator('.diagram svg').first().waitFor({ timeout: TIMEOUT_MS })
    expect((await page.getByRole('definition').allInnerTexts()).slice(0, 5)).toEqual([
      '–',
      'github',
      'local',
      'branch',
      'jsonl',
    ])
    expect(await config.getByRole('radio', { name: 'full (default)' }).isChecked()).toBe(true)
    expect(await page.getByRole('list', { name: 'Upstream steps' }).getByRole('listitem').allInnerTexts()).toEqual([
      'research',
      'spec',
      'spec-review',
      'plan',
      'tickets',
    ])
    expect(await page.locator('dl[aria-label="Adapters"] dd svg').count()).toBe(4)
    expect(await textOf(page, 'Graph ticket')).toContain('Implement a ticket, then check it and open its pull request.')
    expect(await textOf(page, 'Graph ticket')).toContain('✨ implement')
    expect(await textOf(page, 'Graph ticket')).toContain('✨ AI step 💻 command step 👤 human step')
    const graphFirst = await page.evaluate(() => {
      const graph = document.querySelector('[aria-label="Graph ticket"]')
      const steps = document.querySelector('[aria-label="Steps"]')
      return (
        graph !== null &&
        steps !== null &&
        (graph.compareDocumentPosition(steps) & Node.DOCUMENT_POSITION_FOLLOWING) > 0
      )
    })
    expect(graphFirst).toBe(true)
    expect(await page.locator('.diagram svg').count()).toBe(1)
    expect(await rowsOf(page, 'Steps')).toEqual([
      'implement | ticket | skill | claude-code | deep | high | 3 | implement | packages/**',
      'validate | ticket | skill | claude-code | balanced | – | 2 | validate | –',
      'checks | ticket | command | – | – | – | 3 | pnpm test | –',
      'spec-review | upstream | gate | – | – | – | – | – | –',
    ])
    await config.getByRole('radio', { name: 'quick' }).click()
    await waitForRows(page, { table: 'Steps', count: 0 })
    expect(await page.getByRole('list', { name: 'Upstream steps' }).getByRole('listitem').allInnerTexts()).toEqual([
      'tickets',
    ])
    await page.locator('.diagram svg').first().waitFor({ timeout: TIMEOUT_MS })
    expect(await page.locator('.diagram svg').count()).toBe(1)
  })

  it('keeps one row when the state is blocked and all thirteen when it is set back to all, the totals following, the filter holding on the Steps tab', async () => {
    const { page } = await openAll('/project')
    await waitForRows(page, { table: 'Features', count: 13 })
    await page.getByLabel('State', { exact: true }).selectOption('blocked')
    await waitForRows(page, { table: 'Features', count: 1 })
    expect((await rowsOf(page, 'Features'))[0]).toContain('expense-reports | blocked')
    expect(await statValue(page, 'Cost (USD)')).toBe('$6.50')
    expect(await statDetail(page, 'Cost (USD)')).toMatch(/^– · /)
    await tab(page, 'Steps').click()
    await page.waitForURL(/\/project\/steps$/)
    expect(await page.getByLabel('State', { exact: true }).inputValue()).toBe('blocked')
    await tab(page, 'Overview').click()
    await page.getByLabel('State', { exact: true }).selectOption('all')
    await waitForRows(page, { table: 'Features', count: 13 })
  })

  it('narrows the rows to a date range, and the totals follow', async () => {
    const { page } = await openAll('/project')
    await waitForRows(page, { table: 'Features', count: 13 })
    await page.getByLabel('From', { exact: true }).fill('2026-10-25')
    await page.getByLabel('To', { exact: true }).fill('2026-10-30')
    await waitForRows(page, { table: 'Features', count: 2 })
    expect((await rowsOf(page, 'Features')).map((row) => row.split(' | ')[0])).toEqual([
      'expense-reports',
      'leave-requests',
    ])
    expect(await statDetail(page, 'Cost (USD)')).toMatch(/^42.00 AIC · /)
  })

  it('opens on the features started in the last 7 days', async () => {
    const { page, projectQueries } = await open('/project', { now: new Date('2026-11-05T12:00:00.000Z') })
    await waitForRows(page, { table: 'Features', count: 2 })
    expect(projectQueries()).toEqual(['from=2026-10-29'])
    expect(await page.getByRole('radio', { name: '7d' }).isChecked()).toBe(true)
  })

  it('says that no feature matches the filters', async () => {
    const { page } = await open('/project', { now: new Date('2027-01-05T12:00:00.000Z') })
    await page.getByText('No feature for these filters.').waitFor({ timeout: TIMEOUT_MS })
  })

  it('sets the range to the last days with a preset, and clears it with All', async () => {
    const { page } = await openAll('/project')
    await waitForRows(page, { table: 'Features', count: 13 })
    await page.clock.setSystemTime(new Date('2026-11-05T12:00:00.000Z'))
    await page.getByRole('radio', { name: '7d' }).click()
    expect(await page.getByLabel('From', { exact: true }).inputValue()).toBe('2026-10-29')
    expect(await page.getByLabel('To', { exact: true }).inputValue()).toBe('')
    await waitForRows(page, { table: 'Features', count: 2 })
    expect(await page.getByRole('radio', { name: '7d' }).isChecked()).toBe(true)
    await page.getByRole('radio', { name: 'All' }).click()
    expect(await page.getByLabel('From', { exact: true }).inputValue()).toBe('')
    await waitForRows(page, { table: 'Features', count: 13 })
  })

  it('keeps the filters on a failed filtered read, so setting them back shows the rows again', async () => {
    const { page, projectFile } = await openAll('/project')
    await waitForRows(page, { table: 'Features', count: 13 })
    writeFileSync(projectFile, '{ not json')
    await page.getByLabel('State', { exact: true }).selectOption('blocked')
    await page.getByText('the run could not be read').waitFor({ timeout: TIMEOUT_MS })
    await page.getByLabel('State', { exact: true }).selectOption('all')
    await waitForRows(page, { table: 'Features', count: 13 })
  })

  it('shows changed records after Refresh and not before, with no polling', async () => {
    const { page, projectFile, projectRequests } = await openAll('/project')
    await waitForRows(page, { table: 'Features', count: 13 })
    expect(projectRequests()).toBe(1)
    const project = JSON.parse(readFileSync(projectFile, 'utf8'))
    project.features = project.features.slice(0, 2)
    writeFileSync(projectFile, JSON.stringify(project))
    await page.clock.runFor(60_000)
    expect(projectRequests()).toBe(1)
    expect(await rowsOf(page, 'Features')).toHaveLength(13)
    await page.getByRole('button', { name: 'Refresh' }).click()
    await waitForRows(page, { table: 'Features', count: 2 })
    expect(projectRequests()).toBe(2)
  })

  it('reads the records once for every tab', async () => {
    const { page, projectRequests } = await openAll('/project')
    await waitForRows(page, { table: 'Features', count: 13 })
    for (const name of ['Steps', 'Configuration', 'Overview']) {
      await tab(page, name).click()
    }
    await waitForRows(page, { table: 'Features', count: 13 })
    expect(projectRequests()).toBe(1)
  })

  it('refreshes the filters it is not showing too', async () => {
    const { page, projectFile } = await openAll('/project')
    await waitForRows(page, { table: 'Features', count: 13 })
    await page.getByLabel('State', { exact: true }).selectOption('blocked')
    await waitForRows(page, { table: 'Features', count: 1 })
    const project = JSON.parse(readFileSync(projectFile, 'utf8'))
    project.features = project.features.slice(0, 2)
    writeFileSync(projectFile, JSON.stringify(project))
    await page.getByRole('button', { name: 'Refresh' }).click()
    await page.getByLabel('State', { exact: true }).selectOption('all')
    await waitForRows(page, { table: 'Features', count: 2 })
  })

  it('shows the error of a failed first read of the records, with no spinner', async () => {
    const { page } = await openAll('/project', { beforeLoad: (file) => writeFileSync(file, '{ not json') })
    await page.getByText('the run could not be read').waitFor({ timeout: TIMEOUT_MS })
    expect(await page.getByRole('status', { name: 'Loading' }).count()).toBe(0)
  })

  it('keeps the rows and shows the error of a failed Refresh', async () => {
    const { page, projectFile } = await openAll('/project')
    await waitForRows(page, { table: 'Features', count: 13 })
    writeFileSync(projectFile, '{ not json')
    await page.getByRole('button', { name: 'Refresh' }).click()
    await page.getByText('the run could not be read').waitFor({ timeout: TIMEOUT_MS })
    expect(await rowsOf(page, 'Features')).toHaveLength(13)
  })

  it('shows the UTC day the date filter compares, not the local day, in a time zone other than UTC', async () => {
    const { page, projectFile } = await openAll('/project', { timezoneId: 'Europe/Paris' })
    await waitForRows(page, { table: 'Features', count: 13 })
    const project = JSON.parse(readFileSync(projectFile, 'utf8'))
    project.features = [{ ...project.features[2], startedAt: '2026-10-25T23:30:00.000Z' }]
    writeFileSync(projectFile, JSON.stringify(project))
    await page.getByRole('button', { name: 'Refresh' }).click()
    await waitForRows(page, { table: 'Features', count: 1 })
    expect((await rowsOf(page, 'Features'))[0]).toContain('leave-requests | done | 2026-10-25 |')
  })
})
