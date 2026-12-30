import { cpSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { FeatureName } from '@bernard/contracts/ids'
import type { Waiting } from '@bernard/contracts/record/snapshot'
import { tempFolder } from '@bernard/testing/temp-folder'
import { type Browser, chromium, type Locator, type Page } from 'playwright'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { serveFixture } from '#viewer/screenshots/fixture-server.ts'
import type { Actions, Launch } from '#viewer/shared/actions.ts'
import { skipsBrowserTests } from '#viewer/test/browser.ts'
import { newPage } from '#viewer/test/helpers.ts'

const repo = join(import.meta.dirname, '..', '..', '..', '..')
const FIXTURE = join(repo, 'fixtures', 'viewer-run')
const DIST = join(repo, 'dist', 'viewer')
const TIMEOUT_MS = 15_000

let browser: Browser | undefined
let close: (() => void) | undefined
const sources: string[] = []

function copyOfFixture() {
  const source = tempFolder('bernard-language-')
  sources.push(source)
  cpSync(FIXTURE, source, { recursive: true })
  return source
}

function withRetryingTicket(waiting: Waiting) {
  const source = copyOfFixture()
  const file = join(source, '20261104-091500', 'snapshots', 'ticket-02.json')
  writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, 'utf8')), waiting }))
  return source
}

afterEach(async () => {
  await browser?.close()
  browser = undefined
  close?.()
  close = undefined
  for (const source of sources.splice(0)) {
    rmSync(source, { recursive: true, force: true })
  }
})

/** The tooltip opens on a pointer moving over its trigger, not on one that lands there: leaves and enters again until it opens. */
async function hoverUntilTooltip(trigger: Locator, tooltip: Locator) {
  const page = trigger.page()
  await trigger.scrollIntoViewIfNeeded()
  await vi.waitFor(
    async () => {
      await page.mouse.move(0, 0)
      const box = await trigger.boundingBox()
      await page.mouse.move((box?.x ?? 0) + 3, (box?.y ?? 0) + 3)
      await page.mouse.move((box?.x ?? 0) + 5, (box?.y ?? 0) + 4)
      await tooltip.waitFor({ timeout: 1_000 })
    },
    { timeout: TIMEOUT_MS, interval: 200 },
  )
}

async function open(
  path: string,
  {
    locale,
    stored,
    blocked = false,
    actions,
    running = false,
    waits,
    launches = [],
    beforeOpening,
    source = FIXTURE,
  }: {
    locale: string
    stored?: string
    blocked?: boolean
    actions?: Partial<Actions>
    running?: boolean
    waits?: Record<string, Waiting>
    launches?: Launch[]
    beforeOpening?: (page: Page) => Promise<unknown>
    source?: string
  },
): Promise<{ page: Page; url: string }> {
  const served = await serveFixture({
    source,
    dist: DIST,
    running,
    launches,
    ...(actions && { actions }),
    ...(waits && { waits }),
  })
  close = served.close
  browser = await chromium.launch()
  const page = await newPage(browser, { locale, viewport: { width: 1280, height: 500 } })
  if (blocked) {
    await page.addInitScript(() => {
      const refuse = () => {
        throw new DOMException('blocked', 'SecurityError')
      }
      Storage.prototype.getItem = refuse
      Storage.prototype.setItem = refuse
    })
  }
  if (stored !== undefined) {
    await page.addInitScript((language) => localStorage.setItem('language', language), stored)
  }
  await beforeOpening?.(page)
  await page.goto(`${served.url}${path}`)
  return { page, url: served.url }
}

const htmlLang = (page: Page) => page.evaluate(() => document.documentElement.lang)

// Warning: Playwright's click scrolls a sticky header to its place in the flow, the top of the page: the mouse clicks where the switch shows.
async function switchTo(page: Page, name: 'English' | 'Français') {
  const box = await page.getByRole('radio', { name }).boundingBox({ timeout: TIMEOUT_MS })
  if (box === null) {
    throw new Error(`the ${name} switch is not shown`)
  }
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
}

const LOG_LINE = 'bernard: the tracker answered 503, stopping'

const FAILED: Launch = {
  id: 'failed-launch',
  command: 'run',
  feature: 'invoices',
  state: 'failed',
  at: {
    checking: '2026-10-28T09:00:00.000Z',
    spawning: '2026-10-28T09:00:02.000Z',
    failed: '2026-10-28T09:00:05.000Z',
  },
  pid: 4242,
  code: 1,
  log: [LOG_LINE],
}

const BOOTING: Launch = {
  id: 'booting-launch',
  command: 'run',
  feature: 'payroll-export',
  state: 'booting',
  at: { checking: '2026-10-28T09:00:00.000Z', spawning: '2026-10-28T09:00:02.000Z' },
  pid: 4343,
  log: [],
}

const CHECKING: Launch = {
  id: 'checking-launch',
  command: 'resume',
  feature: 'expense-reports',
  state: 'checking',
  at: { checking: '2026-10-28T09:00:00.000Z' },
  log: [],
}

const ENVIRONMENT_FR = "262-plan : attend l'agent 1,5 min"
const ENVIRONMENT_EN = '262-plan: waiting on the agent 1.5 min'

describe.skipIf(skipsBrowserTests)('the language of the viewer', () => {
  it('shows the home page in French with lang="fr" to a browser that reads Canadian French', async () => {
    const { page } = await open('/', { locale: 'fr-CA' })
    await page.getByRole('heading', { name: 'Nouveau run' }).waitFor({ timeout: TIMEOUT_MS })
    expect(await page.getByRole('heading', { name: 'En cours' }).count()).toBe(1)
    expect(await page.getByText(ENVIRONMENT_FR).count()).toBe(1)
    expect(await htmlLang(page)).toBe('fr')
  }, 60_000)

  it('shows the home page in English with lang="en" to a browser that reads a language it does not speak', async () => {
    const { page } = await open('/', { locale: 'de-DE' })
    await page.getByRole('heading', { name: 'New run' }).waitFor({ timeout: TIMEOUT_MS })
    expect(await page.getByRole('heading', { name: 'Running' }).count()).toBe(1)
    expect(await page.getByText(ENVIRONMENT_EN).count()).toBe(1)
    expect(await htmlLang(page)).toBe('en')
  }, 60_000)

  it('has the language switch in the header of the project page, as on the home page', async () => {
    const { page } = await open('/project', { locale: 'en' })
    const header = page.getByRole('banner')
    await header.getByRole('radiogroup', { name: 'Language' }).waitFor({ timeout: TIMEOUT_MS })
    expect(await header.getByRole('radio', { name: 'English' }).isChecked()).toBe(true)
    expect(await header.getByRole('radio', { name: 'Français' }).getAttribute('lang')).toBe('fr')
    expect(await header.getByRole('radio', { name: 'Français' }).innerText()).toBe('FR')
  }, 60_000)

  it('changes the text and lang on a click of the switch, with no reload, on the same route and scroll', async () => {
    const { page, url } = await open('/?by=Alice', { locale: 'en' })
    await page.getByRole('heading', { name: 'New run' }).waitFor({ timeout: TIMEOUT_MS })
    await page.evaluate(() => Reflect.set(window, 'marker', 'kept'))
    await page.mouse.wheel(0, 300)
    await expect.poll(() => page.evaluate(() => window.scrollY), { timeout: TIMEOUT_MS }).toBeGreaterThan(0)
    const scrolled = await page.evaluate(() => window.scrollY)

    await switchTo(page, 'Français')

    await page.getByRole('heading', { name: 'Nouveau run' }).waitFor({ timeout: TIMEOUT_MS })
    expect(await htmlLang(page)).toBe('fr')
    expect(await page.getByLabel('Lancé par', { exact: true }).inputValue()).toBe('Alice')
    expect(await page.evaluate(() => Reflect.get(window, 'marker'))).toBe('kept')
    expect(page.url()).toBe(`${url}/?by=Alice`)
    expect(await page.evaluate(() => window.scrollY)).toBe(scrolled)

    await switchTo(page, 'English')
    await page.getByRole('heading', { name: 'New run' }).waitFor({ timeout: TIMEOUT_MS })
    expect(await htmlLang(page)).toBe('en')
  }, 60_000)

  it('changes the language of the project page on a click of the switch', async () => {
    const { page } = await open('/project', { locale: 'en' })
    await page.getByRole('link', { name: 'Features', exact: true }).waitFor({ timeout: TIMEOUT_MS })
    await switchTo(page, 'Français')
    await expect.poll(() => htmlLang(page), { timeout: TIMEOUT_MS }).toBe('fr')
    expect(await page.getByRole('radiogroup', { name: 'Langue' }).count()).toBe(1)
    expect(new URL(page.url()).pathname).toBe('/project')
  }, 60_000)

  it('keeps the language picked after a reload, over the browser’s', async () => {
    const { page } = await open('/', { locale: 'en' })
    await page.getByRole('heading', { name: 'New run' }).waitFor({ timeout: TIMEOUT_MS })
    await switchTo(page, 'Français')
    await page.getByRole('heading', { name: 'Nouveau run' }).waitFor({ timeout: TIMEOUT_MS })

    await page.reload()

    await page.getByRole('heading', { name: 'Nouveau run' }).waitFor({ timeout: TIMEOUT_MS })
    expect(await htmlLang(page)).toBe('fr')
    expect(await page.getByRole('radio', { name: 'Français' }).isChecked()).toBe(true)
  }, 60_000)

  it('ignores a remembered language that is not supported, and reads the browser’s', async () => {
    const { page } = await open('/', { locale: 'fr-CA', stored: 'de' })
    await page.getByRole('heading', { name: 'Nouveau run' }).waitFor({ timeout: TIMEOUT_MS })
    expect(await htmlLang(page)).toBe('fr')
  }, 60_000)

  it('shows the language of the browser, and still switches, when the browser blocks its storage', async () => {
    const { page } = await open('/', { locale: 'fr-CA', blocked: true })
    await page.getByRole('heading', { name: 'Nouveau run' }).waitFor({ timeout: TIMEOUT_MS })

    await switchTo(page, 'English')

    await page.getByRole('heading', { name: 'New run' }).waitFor({ timeout: TIMEOUT_MS })
    expect(await htmlLang(page)).toBe('en')
  }, 60_000)

  it('names the HeroUI controls in French when the page is French', async () => {
    const trackerIssues = async () => ({ issues: [{ key: 'DATA-20', title: 'Exporter les factures' }], partial: false })
    const { page } = await open('/', { locale: 'en', stored: 'fr', actions: { trackerIssues } })
    await page.getByRole('button', { name: 'Afficher les suggestions' }).waitFor({ timeout: TIMEOUT_MS })

    await switchTo(page, 'English')

    await page.getByRole('button', { name: 'Show suggestions' }).waitFor({ timeout: TIMEOUT_MS })
  }, 60_000)

  it('shows the decisions card, counters, panel and sections in French, and the decisions Bernard wrote as written', async () => {
    const { page } = await open('/features/vat-rates', { locale: 'fr-CA' })
    const card = page.locator('.card', { has: page.getByRole('heading', { name: 'Décisions', exact: true }) })
    await card.getByText('…', { exact: true }).waitFor({ timeout: TIMEOUT_MS })
    expect(await page.getByRole('link', { name: 'feature · spec : 2 décisions', exact: true }).count()).toBe(1)

    await card.getByRole('link', { name: 'Décisions', exact: true }).click()

    const panel = page.getByRole('dialog', { name: 'Décisions', exact: true })
    await panel.getByRole('heading', { level: 3 }).first().waitFor({ timeout: TIMEOUT_MS })
    const sections = await panel.getByRole('heading', { level: 3 }).allInnerTexts()
    expect(sections.map((text) => text.split(/\s*\n\s*/))).toEqual([
      ['feature', 'research #1', '1 décision'],
      ['feature', 'spec #1', '2 décisions'],
      ['feature', 'spec-review', '1 décision'],
    ])
    const row = (question: string) => panel.getByRole('listitem').filter({ hasText: question })
    const gate = await row('Gate spec-review').innerText()
    expect(gate).toMatch(/Réponse\s+Approuvée/)
    expect(gate).toContain('approuvée sans humain')
    expect(gate).toContain('approved without a human, per the gate policy')
    const changed = await row('Are reduced rates in scope?').innerText()
    expect(changed).toContain('changée')
    expect(changed).toMatch(/Choix de l’agent\s+Standard rates only/)
    expect(changed).toMatch(/Pourquoi ce choix\s+The ticket names the standard rate alone\./)
    expect(await row('How are VAT amounts rounded?').innerText()).toMatch(/Autres options\s+Half even, per invoice/)
    expect(await row('The EU TEDB database').innerText()).toContain('prise seule')
    expect(await row('Half up, per line').innerText()).toContain('confirmée')
    const steps = panel.getByRole('combobox', { name: 'Étape' })
    expect(await steps.locator('option').first().innerText()).toBe('Toutes les étapes (4)')
    expect(await panel.getByRole('group', { name: 'Statuts' }).count()).toBe(1)

    await panel.getByRole('button', { name: 'changée 1' }).click()
    await panel.getByText('1 décision sur 4').waitFor({ timeout: TIMEOUT_MS })
    await panel.getByRole('searchbox', { name: 'Chercher une décision' }).fill('zloty')
    await panel.getByRole('status').getByText('Aucune décision pour ces filtres.').waitFor({ timeout: TIMEOUT_MS })
  }, 60_000)

  it('counts the decisions waiting on a human in French', async () => {
    const { page } = await open('/features/fuel-cards', { locale: 'fr-CA' })
    await page
      .getByRole('link', { name: 'feature · research : 1 décision en attente', exact: true })
      .click({ timeout: TIMEOUT_MS })
    const panel = page.getByRole('dialog', { name: 'Décisions', exact: true })
    expect(
      await panel.getByRole('listitem').filter({ hasText: 'When are fuel card charges billed?' }).innerText(),
    ).toContain('en attente')
  }, 60_000)

  it('counts the decisions of a step in French when some await an answer', async () => {
    const copy = join(tmpdir(), `some-awaiting-${process.pid}`)
    cpSync(FIXTURE, copy, { recursive: true })
    const events = join(copy, '20261102-160000', 'events.jsonl')
    writeFileSync(events, readFileSync(events, 'utf8').replace('"status":"changed"', '"status":"awaiting"'))
    try {
      const { page } = await open('/features/vat-rates', { locale: 'fr-CA', source: copy })
      await page
        .getByRole('link', { name: 'feature · spec : 2 décisions, 1 en attente', exact: true })
        .waitFor({ timeout: TIMEOUT_MS })
    } finally {
      rmSync(copy, { recursive: true, force: true })
    }
  }, 60_000)

  it('says in French that a run took no decision', async () => {
    const { page } = await open('/features/payroll-export', { locale: 'fr-CA' })
    await page.getByText('Aucune décision dans ce run.').waitFor({ timeout: TIMEOUT_MS })
  }, 60_000)
})

function listingTheLaunch(listed: Omit<Launch, 'id'>): Partial<Actions> {
  let id: string | undefined
  return {
    run: ({ launch }) => {
      id = launch
      return Promise.resolve({ started: FeatureName.parse(listed.feature) })
    },
    launches: () => (id === undefined ? [] : [{ ...listed, id }]),
  }
}

async function startFromHome(page: Page, { feature, start }: { feature: string; start: string }) {
  await page.getByRole('textbox', { name: 'Feature' }).fill(feature, { timeout: TIMEOUT_MS })
  await page.getByRole('button', { name: start, exact: true }).click({ timeout: TIMEOUT_MS })
}

describe.skipIf(skipsBrowserTests)('the launch page, in the language of the page', () => {
  it('words a launch that failed to start in English, its log as the process wrote it', async () => {
    const { page } = await open(`/launches/${FAILED.id}`, { locale: 'en', launches: [FAILED] })
    await page.getByText('Launch: the process stopped without starting a run.').waitFor({ timeout: TIMEOUT_MS })
    expect(await page.getByText('asked', { exact: true }).count()).toBe(1)
    expect(await page.getByText('duration', { exact: true }).count()).toBe(1)
    expect(await page.getByText('process', { exact: true }).count()).toBe(1)
    expect(await page.getByText('Startup', { exact: true }).count()).toBe(1)
    expect(await page.getByText('What Bernard does before the run writes its start.').count()).toBe(1)
    expect(await page.getByText('The output of the process, as it writes it.').count()).toBe(1)
    expect(await page.getByText('Once the cause is fixed, launch again: Bernard stays ready.').count()).toBe(1)
    expect(await page.getByRole('button', { name: 'Clear' }).count()).toBe(1)
    expect(await page.getByRole('log').innerText()).toBe(LOG_LINE)
    expect(await page.title()).toBe('Factory viewer')
    expect(await htmlLang(page)).toBe('en')
  }, 60_000)

  it('words a launch that failed to start in French, and keeps the log of the process in English', async () => {
    const { page } = await open(`/launches/${FAILED.id}`, { locale: 'fr-CA', launches: [FAILED] })
    await page.getByText('Lancement : le process s’est arrêté sans démarrer de run.').waitFor({ timeout: TIMEOUT_MS })
    expect(await page.getByText('demandé', { exact: true }).count()).toBe(1)
    expect(await page.getByText('durée', { exact: true }).count()).toBe(1)
    expect(await page.getByText('Démarrage', { exact: true }).count()).toBe(1)
    expect(await page.getByText('Ce que fait Bernard avant que le run écrive son début.').count()).toBe(1)
    expect(await page.getByText('La sortie du process, à mesure qu’il l’écrit.').count()).toBe(1)
    expect(await page.getByText('La cause corrigée, relance : Bernard reste prêt.').count()).toBe(1)
    expect(await page.getByRole('button', { name: 'Effacer' }).count()).toBe(1)
    expect(await page.getByRole('log').innerText()).toBe(LOG_LINE)
    expect(await page.title()).toBe('Factory viewer')
    expect(await htmlLang(page)).toBe('fr')
  }, 60_000)

  it('says a launch under way moves to its run once started, in English and in French', async () => {
    const { page: english } = await open(`/launches/${BOOTING.id}`, { locale: 'en', launches: [BOOTING] })
    await english.getByText('Launch: the page moves to the run as soon as it starts.').waitFor({ timeout: TIMEOUT_MS })
    await browser?.close()
    close?.()

    const { page: french } = await open(`/launches/${BOOTING.id}`, { locale: 'fr', launches: [BOOTING] })
    await french.getByText('Lancement : la page passe au run dès qu’il démarre.').waitFor({ timeout: TIMEOUT_MS })
  }, 60_000)

  it('says a resume still checked starts its process once the checks pass, in English and in French', async () => {
    const { page: english } = await open(`/launches/${CHECKING.id}`, { locale: 'en', launches: [CHECKING] })
    await english.getByText('Resume: the page moves to the run as soon as it starts.').waitFor({ timeout: TIMEOUT_MS })
    expect(await english.getByText('The process starts once the checks pass.').count()).toBe(1)
    await browser?.close()
    close?.()

    const { page: french } = await open(`/launches/${CHECKING.id}`, { locale: 'fr', launches: [CHECKING] })
    await french.getByText('Reprise : la page passe au run dès qu’il démarre.').waitFor({ timeout: TIMEOUT_MS })
    expect(await french.getByText('Le process démarre une fois les vérifications passées.').count()).toBe(1)
  }, 60_000)

  it('says in English that a launch is no longer followed, with a link to the home page', async () => {
    const { page } = await open('/launches/forgotten', { locale: 'en' })
    await page.getByRole('heading', { name: 'This launch is no longer followed' }).waitFor({ timeout: TIMEOUT_MS })
    expect(
      await page
        .getByText('Its run started over a minute ago, or it was cleared. Its runs are on the home page.')
        .count(),
    ).toBe(1)
    expect(await page.getByRole('link', { name: 'Home page' }).count()).toBe(1)
    expect(await page.title()).toBe('Factory viewer')
  }, 60_000)

  it('says in French that a launch is no longer followed, with a link to the home page', async () => {
    const { page } = await open('/launches/forgotten', { locale: 'fr' })
    await page.getByRole('heading', { name: 'Ce lancement n’est plus suivi' }).waitFor({ timeout: TIMEOUT_MS })
    expect(
      await page
        .getByText(
          'Son run a démarré il y a plus d’une minute, ou il a été effacé. Ses runs sont sur la page d’accueil.',
        )
        .count(),
    ).toBe(1)
    expect(await page.getByRole('link', { name: 'Page d’accueil' }).count()).toBe(1)
    expect(await htmlLang(page)).toBe('fr')
  }, 60_000)
})

describe.skipIf(skipsBrowserTests)('the toasts of a launch, in the language of the page', () => {
  it('tells in English that the run of a feature started, with a link to open it', async () => {
    const actions = listingTheLaunch({ ...FAILED, state: 'started', run: '20261028-090000', code: undefined })
    const { page } = await open('/', { locale: 'en', actions })
    await startFromHome(page, { feature: 'invoices', start: 'Start' })
    await page.getByText('Run of invoices started').waitFor({ timeout: TIMEOUT_MS })
    expect(await page.getByRole('button', { name: 'Open' }).count()).toBe(1)
  }, 60_000)

  it('tells in French that a feature failed to start, with a link to see it', async () => {
    const { page } = await open('/', { locale: 'fr', actions: listingTheLaunch(FAILED) })
    await startFromHome(page, { feature: 'invoices', start: 'Lancer' })
    await page.getByText('Échec du démarrage de invoices').waitFor({ timeout: TIMEOUT_MS })
    expect(await page.getByRole('button', { name: 'Voir' }).count()).toBe(1)
  }, 60_000)

  it('shows in French the reason the CLI refused a launch, in the English the CLI wrote', async () => {
    const run = () => Promise.resolve({ refused: 'the tracker has no issue DATA-99', why: 'refused' as const })
    const { page } = await open('/', { locale: 'fr', actions: { run } })
    await startFromHome(page, { feature: 'DATA-99', start: 'Lancer' })
    const alert = page.getByRole('alert').filter({ hasText: 'Action refusée' })
    await alert.waitFor({ timeout: TIMEOUT_MS })
    expect(await alert.getByText('the tracker has no issue DATA-99', { exact: true }).count()).toBe(1)
  }, 60_000)
})

describe.skipIf(skipsBrowserTests)('the error page and Bernard loading, in the language of the page', () => {
  const failingRuns = (page: Page) =>
    page.route('**/api/runs', (route) => route.fulfill({ status: 500, json: { error: 'the run could not be read' } }))

  it('says in English that the page could not be shown, and offers to reload it', async () => {
    const { page } = await open('/', { locale: 'en', beforeOpening: failingRuns })
    await page.getByRole('heading', { name: 'This page could not be shown' }).waitFor({ timeout: TIMEOUT_MS })
    expect(await page.getByText('The error comes from the viewer: the runs go on.').count()).toBe(1)
    expect(await page.getByRole('button', { name: 'Reload the page' }).count()).toBe(1)
    expect(await page.getByRole('link', { name: 'Home page' }).count()).toBe(1)
    expect(await page.getByText('Error details', { exact: true }).count()).toBe(1)
    expect(await page.title()).toBe('Factory viewer')
  }, 60_000)

  it('says in French that the page could not be shown, and keeps the error of the server in English', async () => {
    const { page } = await open('/', { locale: 'fr', beforeOpening: failingRuns })
    await page.getByRole('heading', { name: 'Cette page n’a pas pu s’afficher' }).waitFor({ timeout: TIMEOUT_MS })
    expect(await page.getByText('L’erreur vient du viewer : les runs continuent.').count()).toBe(1)
    expect(await page.getByRole('button', { name: 'Recharger la page' }).count()).toBe(1)
    expect(await page.getByRole('link', { name: 'Page d’accueil' }).count()).toBe(1)
    await page.getByText('Détail de l’erreur', { exact: true }).click()
    expect(await page.getByText('the run could not be read', { exact: true }).count()).toBe(1)
    expect(await page.title()).toBe('Factory viewer')
  }, 60_000)

  it('names Bernard loading a block in English and in French', async () => {
    const holdingProject = (page: Page) => page.route('**/api/project?*', () => {})
    const { page: english } = await open('/project', { locale: 'en', beforeOpening: holdingProject })
    await english.getByRole('status').filter({ hasText: 'Loading' }).waitFor({ timeout: TIMEOUT_MS })
    await browser?.close()
    close?.()

    const { page: french } = await open('/project', { locale: 'fr', beforeOpening: holdingProject })
    await french.getByRole('status').filter({ hasText: 'Chargement' }).waitFor({ timeout: TIMEOUT_MS })
  }, 60_000)
})

// Warning: an open drawer is modal and hides the header, so the switch is pressed as assistive technology would, with a click event and no pointer.
const switchUnderDrawer = (page: Page, name: 'English' | 'Français') =>
  page.getByRole('radio', { name, includeHidden: true }).dispatchEvent('click')

const LATER = '20261104-091500'
const ATTEMPT = `${LATER}/ticket-01/implement-1`

const headerStatValue = (page: Page, label: string) =>
  page.locator('dl > div', { has: page.getByText(label, { exact: true }) }).locator('dd')

const icons = (lane: Locator, step: string) =>
  lane
    .locator('div.font-medium', { has: lane.page().getByText(step, { exact: true }) })
    .locator('[aria-label]')
    .evaluateAll((nodes) => nodes.map((node) => node.getAttribute('aria-label')))

describe.skipIf(skipsBrowserTests)('the language of the feature page', () => {
  it.each([
    {
      locale: 'fr-CA',
      back: '← Fonctionnalités',
      tabs: ['Pipeline', 'Tentatives', 'Machines'],
      headings: ['Pipeline', 'Environnements'],
      started: 'démarré',
      startedAt: '03/11/2026 14:10',
      usage: /^656k tok · 7,99\s\$ · 6 min 29 CPU$/,
      peakLabel: 'pic mémoire',
      machinePeak: '1,3 GB local · linux · pss-smaps',
      peak: 'borne haute : les tentatives culminent rarement ensemble',
      title: '■ à l’arrêt · expense-reports — Factory viewer',
      delivered: 'tickets livrés',
      stepLink: 'research : tentative #1, passé',
      sessions: '4 sessions, 246k tok · 3,21\u00a0$ · 3 min 06 CPU',
      depends: 'dépend de 01',
      chip: 'human-review : attend un humain',
      latest: 'dernier run',
    },
    {
      locale: 'en',
      back: '← Features',
      tabs: ['Pipeline', 'Attempts', 'Machines'],
      headings: ['Pipeline', 'Environments'],
      started: 'started',
      startedAt: '11/3/26, 2:10 PM',
      usage: /^656k tok · \$7\.99 · 6 min 29 CPU$/,
      peakLabel: 'peak memory',
      machinePeak: '1.3 GB local · linux · pss-smaps',
      peak: 'upper bound: attempts rarely peak together',
      title: '■ stalled · expense-reports — Factory viewer',
      delivered: 'tickets delivered',
      stepLink: 'research: attempt #1, passed',
      sessions: '4 sessions, 246k tok · $3.21 · 3 min 06 CPU',
      depends: 'depends on 01',
      chip: 'human-review: waits for a human',
      latest: 'latest run',
    },
  ])(
    'shows the run’s header, its tabs and its graph to a $locale browser in its language',
    async (expected) => {
      const { page } = await open('/features/expense-reports', { locale: expected.locale })
      await page.getByRole('link', { name: expected.back }).waitFor({ timeout: TIMEOUT_MS })
      expect(await page.getByRole('tab').allInnerTexts()).toEqual(expected.tabs)
      for (const name of expected.headings) {
        expect(await page.getByRole('heading', { name, exact: true }).count()).toBe(1)
      }
      expect(await headerStatValue(page, expected.started).innerText()).toBe(expected.startedAt)
      expect(await headerStatValue(page, expected.delivered).innerText()).toMatch(/^1 \/ 2/)
      expect(await headerStatValue(page, 'usage').innerText()).toMatch(expected.usage)
      expect(await headerStatValue(page, expected.peakLabel).innerText()).toContain(expected.machinePeak)
      expect(await page.getByText(expected.peak).count()).toBe(1)
      expect(await page.getByLabel(expected.stepLink, { exact: true }).count()).toBe(1)
      expect(await page.getByText(expected.sessions, { exact: true }).count()).toBe(1)
      expect(await page.getByText(expected.depends, { exact: true }).count()).toBe(1)
      expect(await page.getByText(expected.chip, { exact: true }).count()).toBe(1)
      expect(await page.getByRole('button', { name: /Run/ }).innerText()).toContain(expected.latest)
    },
    60_000,
  )

  it.each([
    {
      locale: 'fr-CA',

      kinds: { research: ['IA'], 'spec-review': ['humain'], validate: ['commande'] },
      tooltips: [
        { lane: 0, step: 'research', label: 'IA', description: 'une IA exécute l’étape' },
        { lane: 1, step: 'validate', label: 'commande', description: 'une commande ou un script, sans IA' },
        { lane: 0, step: 'spec-review', label: 'humain', description: 'un humain valide ou mène l’étape' },
      ],
    },
    {
      locale: 'en',

      kinds: { research: ['AI'], 'spec-review': ['human'], validate: ['command'] },
      tooltips: [
        { lane: 0, step: 'research', label: 'AI', description: 'an AI runs the step' },
        { lane: 1, step: 'validate', label: 'command', description: 'a command or a script, with no AI' },
        { lane: 0, step: 'spec-review', label: 'human', description: 'a human approves or leads the step' },
      ],
    },
  ])(
    'labels the kind of each step to a $locale browser in its language',
    async (expected) => {
      const { page } = await open(`/features/expense-reports?run=${LATER}`, { locale: expected.locale })
      await page.locator('section.lane').nth(1).getByText('validate', { exact: true }).waitFor({ timeout: TIMEOUT_MS })
      const lanes = page.locator('section.lane')
      expect(await icons(lanes.first(), 'research')).toEqual(expected.kinds.research)
      expect(await icons(lanes.first(), 'spec-review')).toEqual(expected.kinds['spec-review'])
      expect(await icons(lanes.nth(1), 'validate')).toEqual(expected.kinds.validate)
      for (const { lane, step, label, description } of expected.tooltips) {
        await hoverUntilTooltip(
          lanes
            .nth(lane)
            .locator('div.font-medium', { has: page.getByText(step, { exact: true }) })
            .getByLabel(label),
          page.getByRole('tooltip').filter({ hasText: description }).getByText(label, { exact: true }),
        )
      }
    },
    60_000,
  )

  it.each([
    { locale: 'fr-CA', title: 'Machine XState', snapshot: 'Snapshot brut', actor: 'Acteur' },
    { locale: 'en', title: 'XState machine', snapshot: 'Raw snapshot', actor: 'Actor' },
  ])(
    'shows the machines tab to a $locale browser in its language',
    async ({ locale, title, snapshot, actor }) => {
      const { page } = await open(`/features/expense-reports/machines?run=${LATER}`, { locale })
      await page.getByRole('heading', { name: title }).waitFor({ timeout: TIMEOUT_MS })
      expect(await page.getByRole('heading', { name: snapshot }).count()).toBe(1)
      expect(await page.getByRole('radiogroup', { name: actor }).count()).toBe(1)
    },
    60_000,
  )

  it.each([
    {
      locale: 'fr-CA',
      answer: 'Répondre',
      heading: 'Décisions de research',
      buttons: ['Annuler', 'Tout confirmer', 'Envoyer les réponses'],
      other: 'Autre réponse',
    },
    {
      locale: 'en',
      answer: 'Answer',
      heading: 'Decisions of research',
      buttons: ['Cancel', 'Confirm all', 'Send the answers'],
      other: 'Other answer',
    },
  ])(
    'shows the answers’ dialog to a $locale browser in its language',
    async (expected) => {
      const { page } = await open('/features/fuel-cards', { locale: expected.locale })
      await page.getByRole('button', { name: expected.answer, exact: true }).click({ timeout: TIMEOUT_MS })
      const dialog = page.getByRole('dialog')
      await dialog.getByRole('heading', { name: expected.heading }).waitFor({ timeout: TIMEOUT_MS })
      for (const name of expected.buttons) {
        expect(await dialog.getByRole('button', { name, exact: true }).count()).toBe(1)
      }
      expect(await dialog.getByRole('radio', { name: expected.other }).count()).toBe(1)
    },
    60_000,
  )

  it.each([
    { locale: 'fr-CA', clear: 'Effacer les filtres' },
    { locale: 'en', clear: 'Clear filters' },
  ])(
    'offers to clear the filters to a $locale browser in its language',
    async ({ locale, clear }) => {
      const { page } = await open('/features/vat-rates?decisions=feature/spec', { locale })
      await page.getByRole('dialog').getByRole('button', { name: clear }).waitFor({ timeout: TIMEOUT_MS })
    },
    60_000,
  )

  it.each([
    { locale: 'fr-CA', title: '■ à l’arrêt · expense-reports — Factory viewer' },
    { locale: 'en', title: '■ stalled · expense-reports — Factory viewer' },
  ])(
    'words the title of an ended run in $locale',
    async ({ locale, title }) => {
      const { page } = await open('/features/expense-reports', { locale })
      await expect.poll(() => page.title(), { timeout: TIMEOUT_MS }).toBe(title)
    },
    60_000,
  )

  it.each([
    {
      locale: 'en',
      from: '● starting · payroll-export — Factory viewer',
      to: 'Français' as const,
      after: '● démarrage · payroll-export — Factory viewer',
    },
    {
      locale: 'fr-CA',
      from: '● démarrage · payroll-export — Factory viewer',
      to: 'English' as const,
      after: '● starting · payroll-export — Factory viewer',
    },
  ])(
    'words the title of a live run in $locale, and again on a switch to $to',
    async ({ locale, from, to, after }) => {
      const { page } = await open('/features/payroll-export', { locale, running: true })
      await expect.poll(() => page.title(), { timeout: TIMEOUT_MS }).toBe(from)

      await switchTo(page, to)

      await expect.poll(() => page.title(), { timeout: TIMEOUT_MS }).toBe(after)
    },
    60_000,
  )

  it('keeps the route and the open drawer on a switch of the language', async () => {
    const { page } = await open(`/features/expense-reports?run=${LATER}&attempt=${ATTEMPT}`, { locale: 'en' })
    const dialog = page.getByRole('dialog')
    await dialog.getByText('I read the ticket and the plan').waitFor({ timeout: TIMEOUT_MS })
    const route = page.url()

    await switchUnderDrawer(page, 'Français')

    await expect.poll(() => htmlLang(page), { timeout: TIMEOUT_MS }).toBe('fr')
    await page.locator('[role="tab"]', { hasText: 'Tentatives' }).waitFor({ state: 'attached', timeout: TIMEOUT_MS })
    expect(await dialog.getByText('I read the ticket and the plan').count()).toBe(1)
    expect(page.url()).toBe(route)
  }, 60_000)

  it('keeps the decisions’ filters, picked and typed, on a switch of the language', async () => {
    const { page } = await open('/features/vat-rates?decisions=feature/spec', { locale: 'en' })
    const dialog = page.getByRole('dialog')
    await dialog.getByRole('button', { name: 'Clear filters' }).waitFor({ timeout: TIMEOUT_MS })
    await dialog.getByRole('searchbox').fill('rates')
    const route = page.url()

    await switchUnderDrawer(page, 'Français')

    await dialog.getByRole('button', { name: 'Effacer les filtres' }).waitFor({ timeout: TIMEOUT_MS })
    expect(await dialog.getByRole('searchbox').inputValue()).toBe('rates')
    expect(page.url()).toBe(route)
  }, 60_000)
})

describe.skipIf(skipsBrowserTests)('the language of the run’s actions', () => {
  const Gate = {
    on: 'human' as const,
    step: 'spec-review',
    accepts: ['gate.approved' as const, 'gate.changesRequested' as const, 'pr.merged' as const],
  }
  const Retry = { on: 'retry' as const, step: 'spec', error: 'tests red' }
  const driver = { feature: 'payroll-export', driver: { pid: 2, since: '2026-11-04T10:00:00.000Z' }, inbox: true }

  it.each([
    { locale: 'fr-CA', stop: 'Arrêter' },
    { locale: 'en', stop: 'Stop' },
  ])(
    'shows Stop to a $locale browser on a live run its process drives',
    async ({ locale, stop }) => {
      const { page } = await open('/features/payroll-export', {
        locale,
        running: true,
        actions: { driven: async () => [driver] },
      })
      await page.getByRole('button', { name: stop, exact: true }).waitFor({ timeout: TIMEOUT_MS })
    },
    60_000,
  )

  it.each([
    {
      locale: 'fr-CA',
      buttons: ['Approuver', 'Demander des changements', 'Marquer comme fusionnée'],
      heading: 'Demander des changements sur spec-review',
      feedback: 'Retour',
      send: 'Renvoyer avec ce retour',
    },
    {
      locale: 'en',
      buttons: ['Approve', 'Request changes', 'Mark as merged'],
      heading: 'Request changes on spec-review',
      feedback: 'Feedback',
      send: 'Send back with this feedback',
    },
  ])(
    'shows the gate’s buttons and the request-changes dialog to a $locale browser in its language',
    async (expected) => {
      const { page } = await open('/features/payroll-export', {
        locale: expected.locale,
        running: true,
        waits: { feature: Gate },
        actions: { driven: async () => [driver] },
      })
      for (const name of expected.buttons) {
        await page.getByRole('button', { name, exact: true }).waitFor({ timeout: TIMEOUT_MS })
      }
      const request = page.getByRole('button', { name: expected.buttons[1] ?? '', exact: true })
      await expect.poll(() => request.isEnabled(), { timeout: TIMEOUT_MS }).toBe(true)
      await request.click()
      const dialog = page.getByRole('dialog')
      await dialog.getByRole('heading', { name: expected.heading }).waitFor({ timeout: TIMEOUT_MS })
      expect(await dialog.getByRole('textbox', { name: expected.feedback }).count()).toBe(1)
      expect(await dialog.getByRole('button', { name: expected.send, exact: true }).count()).toBe(1)
    },
    60_000,
  )

  const ticketRetry = {
    on: 'retry' as const,
    step: 'implement',
    error: 'tests red',
    retrySteps: ['plan', 'implement'],
    restored: ['src/payroll.ts'],
  }

  it.each([
    { locale: 'fr-CA', retry: 'Relancer', from: 'Relancer depuis…' },
    { locale: 'en', retry: 'Retry', from: 'Retry from…' },
  ])(
    'shows Retry and Retry from… to a $locale browser on a ticket waiting on a retry',
    async ({ locale, retry, from }) => {
      const { page } = await open('/features/expense-reports', { locale, source: withRetryingTicket(ticketRetry) })
      await page.getByRole('button', { name: retry, exact: true }).waitFor({ timeout: TIMEOUT_MS })
      await page.getByRole('button', { name: from, exact: true }).waitFor({ timeout: TIMEOUT_MS })
    },
    60_000,
  )

  it.each([
    {
      locale: 'fr-CA',
      button: 'Autoriser et relancer',
      heading: 'Autoriser implement à écrire hors de son scope',
    },
    { locale: 'en', button: 'Allow and retry', heading: 'Allow implement to write outside its scope' },
  ])(
    'shows the allow dialog to a $locale browser on a ticket waiting on a retry that restored files',
    async ({ locale, button, heading }) => {
      const { page } = await open('/features/expense-reports', { locale, source: withRetryingTicket(ticketRetry) })
      const trigger = page.getByRole('button', { name: button, exact: true })
      await expect.poll(() => trigger.isEnabled(), { timeout: TIMEOUT_MS }).toBe(true)
      await trigger.click()
      const dialog = page.getByRole('dialog')
      await dialog.getByRole('heading', { name: heading }).waitFor({ timeout: TIMEOUT_MS })
      expect(await dialog.getByText('src/payroll.ts', { exact: true }).count()).toBe(1)
      expect(await dialog.getByRole('button', { name: button, exact: true }).count()).toBe(1)
    },
    60_000,
  )

  it.each([
    { locale: 'fr-CA', retry: 'Relancer' },
    { locale: 'en', retry: 'Retry' },
  ])(
    'shows Retry to a $locale browser on the feature’s wait on a retry',
    async ({ locale, retry }) => {
      const { page } = await open('/features/payroll-export', {
        locale,
        running: true,
        waits: { feature: Retry },
      })
      await page.getByRole('button', { name: retry, exact: true }).waitFor({ timeout: TIMEOUT_MS })
    },
    60_000,
  )

  it.each([
    { locale: 'fr-CA', resume: 'Reprendre' },
    { locale: 'en', resume: 'Resume' },
  ])(
    'shows Resume to a $locale browser on the stalled head of the newest chain',
    async ({ locale, resume }) => {
      const source = copyOfFixture()
      const second = join(source, '20261105-100000')
      cpSync(join(source, '20261103-141000'), second, { recursive: true })
      writeFileSync(
        join(second, 'run.json'),
        JSON.stringify({ feature: 'expense-reports', command: 'run', pid: 4, startedAt: '2026-11-05T10:00:00.000Z' }),
      )
      const { page } = await open('/features/expense-reports?run=20261105-100000', { locale, source })
      await page.getByRole('button', { name: resume, exact: true }).waitFor({ timeout: TIMEOUT_MS })
    },
    60_000,
  )

  it.each([
    { locale: 'fr-CA', title: 'Run introuvable', back: 'Retour aux fonctionnalités' },
    { locale: 'en', title: 'Run not found', back: 'Back to features' },
  ])(
    'says $title to a $locale browser at an unknown feature’s URL',
    async ({ locale, title, back }) => {
      const { page } = await open('/features/no-such-feature', { locale })
      await page.getByText(title).waitFor({ timeout: TIMEOUT_MS })
      expect(await page.getByRole('link', { name: back }).count()).toBe(1)
    },
    60_000,
  )
})
