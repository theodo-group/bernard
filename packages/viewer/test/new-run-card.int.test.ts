import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { type Browser, chromium, type Page } from 'playwright'
import { afterEach, describe, expect, it } from 'vitest'
import { serveFixture } from '../screenshots/fixture-server.ts'
import type { ActionResult, Actions } from '../shared/actions.ts'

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
let release: (() => void) | undefined

afterEach(async () => {
  release?.()
  release = undefined
  await browser?.close()
  browser = undefined
  close?.()
  close = undefined
})

async function home(actions: Partial<Actions>): Promise<Page> {
  const served = await serveFixture({
    source: FIXTURE,
    dist: DIST,
    actions: { pipelines: { names: ['feature', 'api'], defaultPipeline: 'feature' }, ...actions },
  })
  close = served.close
  browser = await chromium.launch()
  const page = await browser.newPage({ locale: 'en-US', timezoneId: 'UTC' })
  await page.goto(served.url)
  return page
}

function checkingRuns() {
  const held = new Promise<void>((resolve) => {
    release = resolve
  })
  const runs: Parameters<Actions['run']>[0][] = []
  const run = async (request: Parameters<Actions['run']>[0]): Promise<ActionResult> => {
    runs.push(request)
    await held
    return { started: request.feature }
  }
  return { runs, run }
}

const featureField = (page: Page) => page.getByRole('textbox', { name: 'Feature' })
const launchButton = (page: Page) => page.getByRole('button', { name: 'Lancer' })
const pipelineTrigger = (page: Page) => page.getByRole('button', { name: /Pipeline/ })

async function launch(page: Page, feature: string) {
  await featureField(page).fill(feature, { timeout: TIMEOUT_MS })
  await launchButton(page).click({ timeout: TIMEOUT_MS })
}

// biome-ignore lint/style/noProcessEnv: the screenshots workflow sets it so a missing Chromium fails instead of skipping
describe.skipIf(!canShoot && !process.env.REQUIRE_CHROMIUM)('the Nouveau run card', () => {
  it('empties its fields once a run is asked, and launches another feature while the first is still checked', async () => {
    const { runs, run } = checkingRuns()
    const page = await home({ run })
    await pipelineTrigger(page).click({ timeout: TIMEOUT_MS })
    await page.getByRole('option', { name: 'api' }).click({ timeout: TIMEOUT_MS })
    await page.getByText('Repartir de zéro', { exact: true }).click({ timeout: TIMEOUT_MS })
    await launch(page, 'invoices')
    await page.getByRole('dialog').getByRole('button', { name: 'Repartir de zéro' }).click({ timeout: TIMEOUT_MS })

    await expect.poll(() => featureField(page).inputValue(), { timeout: TIMEOUT_MS }).toBe('')
    expect(await pipelineTrigger(page).textContent()).toContain('feature')
    expect(await page.getByRole('checkbox', { name: 'Repartir de zéro' }).isChecked()).toBe(false)

    await launch(page, 'payroll-export')
    await expect.poll(() => runs.length, { timeout: TIMEOUT_MS }).toBe(2)
    expect(runs.map(({ feature, pipeline, fresh }) => ({ feature, pipeline, fresh }))).toEqual([
      { feature: 'invoices', pipeline: 'api', fresh: true },
      { feature: 'payroll-export', pipeline: 'feature', fresh: false },
    ])
  }, 60_000)

  it('offers to resume the feature a refused run named, though its field was emptied', async () => {
    const resumes: string[] = []
    const page = await home({
      run: ({ feature }) => Promise.resolve({ refused: `feature ${feature} has a record: resume it`, why: 'recorded' }),
      resume: ({ feature }) => {
        resumes.push(feature)
        return Promise.resolve({ started: feature })
      },
    })
    await launch(page, 'invoices')

    const dialog = page.getByRole('dialog')
    await dialog.getByRole('heading', { name: 'invoices a déjà un record' }).waitFor({ timeout: TIMEOUT_MS })
    expect(await featureField(page).inputValue()).toBe('')
    await dialog.getByRole('button', { name: 'Reprendre' }).click({ timeout: TIMEOUT_MS })
    await expect.poll(() => resumes, { timeout: TIMEOUT_MS }).toEqual(['invoices'])
  }, 60_000)

  it('shows the refusal of a launch under its feature, until the next launch', async () => {
    const page = await home({
      run: ({ feature }) => Promise.resolve({ refused: `no tracker ticket ${feature}`, why: 'refused' }),
    })
    await launch(page, 'invoices')
    await page.getByRole('alert').getByText('no tracker ticket invoices').waitFor({ timeout: TIMEOUT_MS })
    await launch(page, 'payroll-export')
    await page.getByRole('alert').getByText('no tracker ticket payroll-export').waitFor({ timeout: TIMEOUT_MS })
    expect(await page.getByRole('alert').getByText('no tracker ticket invoices').count()).toBe(0)
    expect(await page.getByRole('alert').getByText('payroll-export : Action refusée').count()).toBe(1)
  }, 60_000)
})
