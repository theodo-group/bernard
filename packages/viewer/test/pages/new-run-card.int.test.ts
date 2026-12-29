import { join } from 'node:path'
import { FeatureName } from '@bernard/contracts/ids'
import { type Browser, chromium, type Locator, type Page } from 'playwright'
import { afterEach, describe, expect, it } from 'vitest'
import { serveFixture } from '#viewer/screenshots/fixture-server.ts'
import type { ActionResult, Actions, OpenIssues } from '#viewer/shared/actions.ts'
import { skipsBrowserTests } from '#viewer/test/browser.ts'
import { newPage } from '#viewer/test/helpers.ts'

const repo = join(import.meta.dirname, '..', '..', '..', '..')
const FIXTURE = join(repo, 'fixtures', 'viewer-run')
const DIST = join(repo, 'dist', 'viewer')
const TIMEOUT_MS = 15_000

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

async function home(
  actions: Partial<Actions>,
  { beforeOpening }: { beforeOpening?: (page: Page) => Promise<void> } = {},
) {
  const served = await serveFixture({
    source: FIXTURE,
    dist: DIST,
    actions: { pipelines: { names: ['feature', 'api'], defaultPipeline: 'feature', generated: [] }, ...actions },
  })
  close = served.close
  browser = await chromium.launch()
  // Warning: while the list animates open, Playwright retries a click then scrolls the page, which closes the list.
  const page = await newPage(browser, { reducedMotion: 'reduce' })
  await beforeOpening?.(page)
  await page.goto(served.url)
  return page
}

const LISTED: OpenIssues = {
  issues: [
    { key: 'DATA-20', title: 'Exporter les factures', status: 'Refinement team · Ready for next team' },
    { key: 'DATA-21', title: 'Payer le personnel', status: 'In progress' },
    { key: 'DATA-3', title: 'Régler les écarts de caisse' },
  ],
  partial: false,
}

function listing(listed: OpenIssues = LISTED) {
  let reads = 0
  const trackerIssues = async () => {
    reads += 1
    return listed
  }
  return { reads: () => reads, trackerIssues }
}

function checkingRuns() {
  const held = new Promise<void>((resolve) => {
    release = resolve
  })
  const runs: Parameters<Actions['run']>[0][] = []
  const run = async (request: Parameters<Actions['run']>[0]): Promise<ActionResult> => {
    runs.push(request)
    await held
    return { started: request.feature ?? FeatureName.parse('maintenance-2026-12-23') }
  }
  return { runs, run }
}

const MAINTAINED: Actions['pipelines'] = {
  names: ['feature', 'maintenance'],
  defaultPipeline: 'feature',
  generated: ['maintenance'],
}

const featureField = (page: Page) => page.getByRole('textbox', { name: 'Feature' })
const issuesField = (page: Page) => page.getByRole('combobox', { name: 'Feature' })
const launchButton = (page: Page) => page.getByRole('button', { name: 'Start' })
const pipelineTrigger = (page: Page) => page.getByRole('button', { name: /Pipeline/ })
const freshBox = (page: Page) => page.getByRole('checkbox', { name: 'Start from scratch' })
const formLabels = (page: Page) => page.locator('form [data-slot="label"]').allTextContents()

async function pickPipeline(page: Page, name: string) {
  await pipelineTrigger(page).click({ timeout: TIMEOUT_MS })
  await page.getByRole('option', { name }).click({ timeout: TIMEOUT_MS })
}

async function launch(page: Page, feature: string) {
  await featureField(page).or(issuesField(page)).fill(feature, { timeout: TIMEOUT_MS })
  await launchButton(page).click({ timeout: TIMEOUT_MS })
}

describe.skipIf(skipsBrowserTests)('the New run card', () => {
  it('empties its fields once a run is asked, and launches another feature while the first is still checked', async () => {
    const { runs, run } = checkingRuns()
    const page = await home({ run })
    await pipelineTrigger(page).click({ timeout: TIMEOUT_MS })
    await page.getByRole('option', { name: 'api' }).click({ timeout: TIMEOUT_MS })
    await page.getByText('Start from scratch', { exact: true }).click({ timeout: TIMEOUT_MS })
    await launch(page, 'invoices')
    await page.getByRole('dialog').getByRole('button', { name: 'Start from scratch' }).click({ timeout: TIMEOUT_MS })

    await expect.poll(() => featureField(page).inputValue(), { timeout: TIMEOUT_MS }).toBe('')
    expect(await pipelineTrigger(page).textContent()).toContain('feature')
    expect(await page.getByRole('checkbox', { name: 'Start from scratch' }).isChecked()).toBe(false)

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
    await dialog.getByRole('heading', { name: 'invoices already has a record' }).waitFor({ timeout: TIMEOUT_MS })
    expect(await featureField(page).inputValue()).toBe('')
    await dialog.getByRole('button', { name: 'Resume' }).click({ timeout: TIMEOUT_MS })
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
    expect(await page.getByRole('alert').getByText('payroll-export: Action refused').count()).toBe(1)
  }, 60_000)

  it('lists each open issue of the tracker with its key, title and status', async () => {
    const page = await home({ trackerIssues: listing().trackerIssues })
    await issuesField(page).click({ timeout: TIMEOUT_MS })

    await page.getByRole('option').first().waitFor({ timeout: TIMEOUT_MS })
    expect(await page.getByRole('option').allTextContents()).toEqual([
      'DATA-20Exporter les facturesRefinement team · Ready for next team',
      'DATA-21Payer le personnelIn progress',
      'DATA-3Régler les écarts de caisse',
    ])
  }, 60_000)

  it('narrows the issues on their key, title or status, ignoring case and accents', async () => {
    const page = await home({ trackerIssues: listing().trackerIssues })
    const narrowed = async (typed: string) => {
      await issuesField(page).fill(typed, { timeout: TIMEOUT_MS })
      await page.getByRole('option').first().waitFor({ timeout: TIMEOUT_MS })
      return page.getByRole('option').allTextContents()
    }

    expect(await narrowed('refinement team')).toEqual([
      'DATA-20Exporter les facturesRefinement team · Ready for next team',
    ])
    expect(await narrowed('REGLER LES ECARTS')).toEqual(['DATA-3Régler les écarts de caisse'])
    expect(await narrowed('data-21')).toEqual(['DATA-21Payer le personnelIn progress'])
  }, 60_000)

  it('fills the field with the key of a picked issue and launches nothing until Start', async () => {
    const { runs, run } = checkingRuns()
    const page = await home({ run, trackerIssues: listing().trackerIssues })
    await issuesField(page).fill('factures', { timeout: TIMEOUT_MS })
    await page.getByRole('option', { name: /DATA-20/ }).click({ timeout: TIMEOUT_MS })

    await expect.poll(() => issuesField(page).inputValue(), { timeout: TIMEOUT_MS }).toBe('DATA-20')
    expect(runs).toEqual([])

    await launchButton(page).click({ timeout: TIMEOUT_MS })
    await expect.poll(() => runs.length, { timeout: TIMEOUT_MS }).toBe(1)
    expect(runs.map(({ feature, pipeline, fresh }) => ({ feature, pipeline, fresh }))).toEqual([
      { feature: 'DATA-20', pipeline: 'feature', fresh: false },
    ])
  }, 60_000)

  it('launches a free slug and a key absent from the list as typed', async () => {
    const { runs, run } = checkingRuns()
    const page = await home({ run, trackerIssues: listing().trackerIssues })
    for (const feature of ['payroll-export', 'DATA-99']) {
      await launch(page, feature)
      await expect.poll(() => issuesField(page).inputValue(), { timeout: TIMEOUT_MS }).toBe('')
    }

    await expect.poll(() => runs.length, { timeout: TIMEOUT_MS }).toBe(2)
    expect(runs.map(({ feature, fresh }) => ({ feature, fresh }))).toEqual([
      { feature: 'payroll-export', fresh: false },
      { feature: 'DATA-99', fresh: false },
    ])
  }, 60_000)

  it('starts a picked issue from scratch once Start from scratch is confirmed', async () => {
    const { runs, run } = checkingRuns()
    const page = await home({ run, trackerIssues: listing().trackerIssues })
    await issuesField(page).click({ timeout: TIMEOUT_MS })
    await page.getByRole('option', { name: /DATA-21/ }).click({ timeout: TIMEOUT_MS })
    await page.getByText('Start from scratch', { exact: true }).click({ timeout: TIMEOUT_MS })
    await launchButton(page).click({ timeout: TIMEOUT_MS })
    await page.getByRole('dialog').getByRole('button', { name: 'Start from scratch' }).click({ timeout: TIMEOUT_MS })

    await expect.poll(() => runs.length, { timeout: TIMEOUT_MS }).toBe(1)
    expect(runs.map(({ feature, fresh }) => ({ feature, fresh }))).toEqual([{ feature: 'DATA-21', fresh: true }])
  }, 60_000)

  it('accepts typing and launches while the list is still loading', async () => {
    const { runs, run } = checkingRuns()
    const pending = new Promise<OpenIssues>(() => {})
    const page = await home({ run, trackerIssues: () => pending })
    await launch(page, 'invoices')

    await expect.poll(() => runs.map(({ feature }) => feature), { timeout: TIMEOUT_MS }).toEqual(['invoices'])
  }, 60_000)

  it('notes the list is unavailable when the tracker fails, shows no detail, and still launches', async () => {
    const { runs, run } = checkingRuns()
    const page = await home({
      run,
      trackerIssues: () => Promise.reject(new Error('JIRA_TOKEN=s3cr3t was refused by acme.atlassian.net')),
    })

    await page.getByText('Liste des tickets indisponible').waitFor({ timeout: TIMEOUT_MS })
    expect(await page.getByText(/s3cr3t|atlassian|tracker unavailable/).count()).toBe(0)
    await launch(page, 'invoices')
    await expect.poll(() => runs.map(({ feature }) => feature), { timeout: TIMEOUT_MS }).toEqual(['invoices'])
  }, 60_000)

  it('keeps its fields on one line when a note shows under Feature', async () => {
    const page = await home({ trackerIssues: () => Promise.reject(new Error('tracker down')) })
    await page.getByText('Liste des tickets indisponible').waitFor({ timeout: TIMEOUT_MS })

    const topOf = async (located: Locator) => (await located.boundingBox({ timeout: TIMEOUT_MS }))?.y
    const label = (text: string) => page.locator('form [data-slot="label"]').filter({ hasText: text })
    const labelTop = await topOf(label('Feature'))
    expect(labelTop).toBeTypeOf('number')
    expect(await topOf(label('Pipeline'))).toBe(labelTop)
    expect(await topOf(label('Start from scratch'))).toBe(labelTop)
    expect(await topOf(pipelineTrigger(page))).toBe(await topOf(issuesField(page)))
  }, 60_000)

  it('asks for the key of an absent issue when the list is partial', async () => {
    const page = await home({ trackerIssues: listing({ ...LISTED, partial: true }).trackerIssues })

    await page.getByText('Liste partielle : saisissez la clé d’un ticket absent').waitFor({ timeout: TIMEOUT_MS })
    expect(await page.getByText('Liste des tickets indisponible').count()).toBe(0)
  }, 60_000)

  it('shows no partial note when the list is whole', async () => {
    const page = await home({ trackerIssues: listing().trackerIssues })
    await issuesField(page).click({ timeout: TIMEOUT_MS })
    await page.getByRole('option').first().waitFor({ timeout: TIMEOUT_MS })

    expect(await page.getByText(/Liste partielle|Liste des tickets indisponible/).count()).toBe(0)
  }, 60_000)

  it('keeps the plain field and asks for no list when the project has no tracker', async () => {
    const { runs, run } = checkingRuns()
    const asked: string[] = []
    const page = await home(
      { run },
      { beforeOpening: async (opening) => void opening.on('request', (request) => asked.push(request.url())) },
    )
    await launch(page, 'invoices')

    await expect.poll(() => runs.map(({ feature }) => feature), { timeout: TIMEOUT_MS }).toEqual(['invoices'])
    expect(await issuesField(page).count()).toBe(0)
    expect(asked.filter((url) => url.includes('/api/tracker-issues'))).toEqual([])
  }, 60_000)

  it('reads the list again on opening once a failed read is over a minute old', async () => {
    let reads = 0
    const trackerIssues = async () => {
      reads += 1
      if (reads === 1) {
        throw new Error('tracker down')
      }
      return LISTED
    }
    const page = await home({ trackerIssues }, { beforeOpening: (opening) => opening.clock.install() })
    await page.getByText('Liste des tickets indisponible').waitFor({ timeout: TIMEOUT_MS })

    await page.clock.fastForward(61_000)
    await issuesField(page).click({ timeout: TIMEOUT_MS })
    await page.getByText('Liste des tickets indisponible').waitFor({ state: 'detached', timeout: TIMEOUT_MS })
    expect(reads).toBe(2)
  }, 60_000)

  it('reads the list once at mount, again on opening only once it is over a minute old, and never polls', async () => {
    const { reads, trackerIssues } = listing()
    const page = await home({ trackerIssues }, { beforeOpening: (opening) => opening.clock.install() })
    const openField = async () => {
      await issuesField(page).click({ timeout: TIMEOUT_MS })
      await page.getByRole('option').first().waitFor({ timeout: TIMEOUT_MS })
      await page.keyboard.press('Escape')
      await page.getByRole('heading', { name: 'New run' }).click({ timeout: TIMEOUT_MS })
    }
    const landed = async () => {
      await page.evaluate(() => fetch('/api/actions').then(() => undefined))
      await new Promise((resolve) => setTimeout(resolve, 300))
    }
    await expect.poll(reads, { timeout: TIMEOUT_MS }).toBe(1)
    await landed()
    expect(reads()).toBe(1)

    await page.clock.fastForward(30_000)
    await openField()
    await landed()
    expect(reads()).toBe(1)

    await page.clock.fastForward(31_000)
    await openField()
    await expect.poll(reads, { timeout: TIMEOUT_MS }).toBe(2)
    await landed()
    expect(reads()).toBe(2)

    await page.clock.fastForward(10 * 60_000)
    await landed()
    expect(reads()).toBe(2)
  }, 60_000)

  it('shows Pipeline before Feature in the form', async () => {
    const page = await home({})
    await featureField(page).waitFor({ timeout: TIMEOUT_MS })

    expect(await formLabels(page)).toEqual(['Pipeline', 'Feature', 'Start from scratch'])
  }, 60_000)

  it('disables Feature and Start from scratch on a generated pipeline, keeps every field, and launches with no feature', async () => {
    const { runs, run } = checkingRuns()
    const page = await home({ run, pipelines: MAINTAINED })
    await featureField(page).waitFor({ timeout: TIMEOUT_MS })
    expect(await launchButton(page).isDisabled()).toBe(true)

    await pickPipeline(page, 'maintenance')

    await expect.poll(() => featureField(page).isDisabled(), { timeout: TIMEOUT_MS }).toBe(true)
    expect(await featureField(page).getAttribute('placeholder')).toBe('generated by Bernard')
    expect(await featureField(page).inputValue()).toBe('')
    expect(await freshBox(page).isDisabled()).toBe(true)
    expect(await launchButton(page).isDisabled()).toBe(false)
    expect(await formLabels(page)).toEqual(['Pipeline', 'Feature', 'Start from scratch'])

    await launchButton(page).click({ timeout: TIMEOUT_MS })
    await expect.poll(() => runs.length, { timeout: TIMEOUT_MS }).toBe(1)
    expect(runs.map(({ launch: _, ...request }) => request)).toEqual([{ pipeline: 'maintenance', fresh: false }])
  }, 60_000)

  it('disables the tracker field on a generated pipeline, saying the name is generated', async () => {
    const page = await home({ pipelines: MAINTAINED, trackerIssues: listing().trackerIssues })
    await issuesField(page).waitFor({ timeout: TIMEOUT_MS })

    await pickPipeline(page, 'maintenance')

    await expect.poll(() => issuesField(page).isDisabled(), { timeout: TIMEOUT_MS }).toBe(true)
    expect(await issuesField(page).getAttribute('placeholder')).toBe('generated by Bernard')
    expect(await launchButton(page).isDisabled()).toBe(false)
  }, 60_000)

  it('shows a refused launch on a generated pipeline under the pipeline name', async () => {
    const page = await home({
      pipelines: { ...MAINTAINED, defaultPipeline: 'maintenance' },
      run: () => Promise.resolve({ refused: 'the records are unreachable', why: 'refused' }),
    })
    await launchButton(page).click({ timeout: TIMEOUT_MS })

    await page.getByRole('alert').getByText('the records are unreachable').waitFor({ timeout: TIMEOUT_MS })
    expect(await page.getByRole('alert').getByText('maintenance: Action refused').count()).toBe(1)
  }, 60_000)

  it('opens on a generated default pipeline with Feature disabled and Start enabled', async () => {
    const page = await home({ pipelines: { ...MAINTAINED, defaultPipeline: 'maintenance' } })
    await featureField(page).waitFor({ timeout: TIMEOUT_MS })

    expect(await featureField(page).isDisabled()).toBe(true)
    expect(await launchButton(page).isDisabled()).toBe(false)
  }, 60_000)

  it('requires a feature on a required pipeline: Start stays disabled until it is filled', async () => {
    const { runs, run } = checkingRuns()
    const page = await home({ run, pipelines: MAINTAINED })
    await featureField(page).waitFor({ timeout: TIMEOUT_MS })

    expect(await featureField(page).isDisabled()).toBe(false)
    expect(await featureField(page).getAttribute('placeholder')).toBe('slug or tracker key')
    expect(await launchButton(page).isDisabled()).toBe(true)
    await featureField(page).fill('invoices', { timeout: TIMEOUT_MS })
    expect(await launchButton(page).isDisabled()).toBe(false)

    await launchButton(page).click({ timeout: TIMEOUT_MS })
    await expect.poll(() => runs.length, { timeout: TIMEOUT_MS }).toBe(1)
    expect(runs.map(({ launch: _, ...request }) => request)).toEqual([
      { feature: 'invoices', pipeline: 'feature', fresh: false },
    ])
  }, 60_000)

  it('re-enables Feature and Start from scratch, unticked, when a required pipeline is picked back', async () => {
    const page = await home({ pipelines: MAINTAINED })
    await featureField(page).fill('invoices', { timeout: TIMEOUT_MS })
    await page.getByText('Start from scratch', { exact: true }).click({ timeout: TIMEOUT_MS })
    expect(await freshBox(page).isChecked()).toBe(true)

    await pickPipeline(page, 'maintenance')
    await expect.poll(() => freshBox(page).isChecked(), { timeout: TIMEOUT_MS }).toBe(false)
    await pickPipeline(page, 'feature')

    await expect.poll(() => featureField(page).isDisabled(), { timeout: TIMEOUT_MS }).toBe(false)
    expect(await freshBox(page).isDisabled()).toBe(false)
    expect(await freshBox(page).isChecked()).toBe(false)
  }, 60_000)

  it('empties a typed feature when a generated pipeline is picked, and keeps Start disabled when it is picked back', async () => {
    const page = await home({ pipelines: MAINTAINED })
    await featureField(page).fill('invoices', { timeout: TIMEOUT_MS })

    await pickPipeline(page, 'maintenance')
    await pickPipeline(page, 'feature')

    await expect.poll(() => featureField(page).isDisabled(), { timeout: TIMEOUT_MS }).toBe(false)
    expect(await featureField(page).inputValue()).toBe('')
    expect(await launchButton(page).isDisabled()).toBe(true)
  }, 60_000)
})
