import { cpSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { FeatureName } from '@bernard/contracts/ids'
import { type Browser, chromium, type Page } from 'playwright'
import { afterEach, describe, expect, it } from 'vitest'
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

afterEach(async () => {
  await browser?.close()
  browser = undefined
  close?.()
  close = undefined
})

async function open(
  path: string,
  {
    locale,
    stored,
    blocked = false,
    actions,
    launches = [],
    beforeOpening,
    source = FIXTURE,
  }: {
    locale: string
    stored?: string
    blocked?: boolean
    actions?: Partial<Actions>
    launches?: Launch[]
    beforeOpening?: (page: Page) => Promise<unknown>
    source?: string
  },
): Promise<{ page: Page; url: string }> {
  const served = await serveFixture({ source, dist: DIST, launches, ...(actions && { actions }) })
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
