import { join } from 'node:path'
import { type Browser, chromium, type Page } from 'playwright'
import { afterEach, describe, expect, it } from 'vitest'
import { serveFixture } from '#viewer/screenshots/fixture-server.ts'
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

/** A page of the project, in the language `locale` reads, with the fixture's features of every date. */
async function open(path: string, { locale, all }: { locale: string; all?: string }): Promise<Page> {
  const served = await serveFixture({ source: FIXTURE, dist: DIST })
  close = served.close
  browser = await chromium.launch()
  const page = await newPage(browser, { locale })
  await page.goto(`${served.url}${path}`)
  if (all !== undefined) {
    await page.getByRole('radio', { name: all, exact: true }).click({ timeout: TIMEOUT_MS })
  }
  return page
}

const spaced = (text: string) => text.replace(/\s+/g, ' ').trim()

const grid = (page: Page, name: string) => page.getByRole('grid', { name, exact: true })

const region = (page: Page, name: string) => page.getByRole('region', { name, exact: true })

const textOf = async (page: Page, name: string) => spaced(await region(page, name).innerText())

async function rowsOf(page: Page, table: string): Promise<string[]> {
  const texts = await grid(page, table)
    .getByRole('row')
    .evaluateAll((all) =>
      all.map((row) => [...row.querySelectorAll('th, td')].map((cell) => cell.textContent?.trim()).join(' | ')),
    )
  return texts.slice(1).map(spaced)
}

const waitForRows = (page: Page, { table, count }: { table: string; count: number }) =>
  expect.poll(async () => (await rowsOf(page, table)).length, { timeout: TIMEOUT_MS }).toBe(count)

const card = (page: Page, label: string) => page.locator('dl > div', { hasText: label }).first().locator('dd')

const optionsOf = async (page: Page, label: string) =>
  (await page.getByLabel(label, { exact: true }).locator('option').allInnerTexts()).map(spaced)

async function menuItems(page: Page, name: string): Promise<string[]> {
  const menu = page.getByRole('menu', { name })
  await menu.waitFor({ timeout: TIMEOUT_MS })
  return menu.getByRole('menuitem').allInnerTexts()
}

/** The URL the menu item asks the export from, answered with no content so the page stays. */
async function exported(page: Page, { button, item }: { button: string; item: string }): Promise<string> {
  const asked = new Promise<string>((resolve) =>
    page.route('**/api/project/interventions.*', (route) => {
      resolve(route.request().url())
      return route.fulfill({ status: 204 })
    }),
  )
  await page.getByRole('button', { name: button, exact: true }).click()
  await page.getByRole('menuitem', { name: item, exact: true }).click()
  const url = await asked
  await page.unrouteAll()
  return url
}

describe.skipIf(skipsBrowserTests)('the project page in English and in French', () => {
  it('shows the overview in French: its summary, tabs, filters, cards, tables and charts', async () => {
    const page = await open('/project', { locale: 'fr-CA', all: 'Tout' })
    await waitForRows(page, { table: 'Features', count: 13 })
    expect(await page.getByRole('heading', { name: 'Projet', exact: true }).count()).toBe(1)
    expect(await page.getByText('13 features · 80 tentatives · 33 / 37 tickets livrés').count()).toBe(1)
    expect(await page.getByRole('tablist', { name: 'Vues du projet' }).getByRole('tab').allInnerTexts()).toEqual([
      'Vue d’ensemble',
      'Étapes',
      'Configuration',
    ])
    expect(await page.getByRole('button', { name: 'Actualiser' }).count()).toBe(1)
    expect(
      (await page.getByRole('radiogroup', { name: 'Période' }).getByRole('radio').allInnerTexts()).map(spaced),
    ).toEqual(['7 j', '30 j', '90 j', 'Tout'])
    expect(await page.getByLabel('Du', { exact: true }).count()).toBe(1)
    expect(await page.getByLabel('Au', { exact: true }).count()).toBe(1)
    expect(await optionsOf(page, 'État')).toEqual(['tous', 'en cours', 'bloquée', 'terminée', 'inachevée'])
    expect((await optionsOf(page, 'Étape'))[0]).toBe('tous')
    expect((await optionsOf(page, 'Cas d’usage'))[0]).toBe('tous')

    expect((await card(page, 'Tickets').allInnerTexts()).map(spaced)).toEqual([
      '33 / 37',
      '89 % des tickets livrés',
      '',
    ])
    expect(spaced(await card(page, 'Interventions humaines').nth(1).innerText())).toBe(
      '54 % des features ont demandé un humain, 10 interventions',
    )
    expect((await card(page, 'Taux de premier passage').allInnerTexts()).map(spaced).slice(0, 2)).toEqual([
      '83 %',
      '25 sur 30 tickets livrés sans que personne n’intervienne',
    ])
    expect((await card(page, 'Coût (USD)').allInnerTexts()).map(spaced)).toEqual([
      '17,25 $',
      '80,00 AIC · 570k tok en entrée, 120k tok en sortie · 12 runs n’ont enregistré aucun usage',
    ])
    expect((await card(page, 'Durée moyenne d’un run').allInnerTexts()).map(spaced)).toEqual([
      '4 min 16',
      'Sur les 68 chronométrés de 80 runs, 4 h 50 au total',
    ])

    expect(await grid(page, 'Features').getByRole('columnheader').allInnerTexts()).toEqual([
      'Feature',
      'État',
      'Démarrée',
      'Dernière activité',
      'Tickets',
      'Tentatives',
      'Interventions humaines',
      'Temps passé',
      'Coût',
    ])
    const features = await rowsOf(page, 'Features')
    expect(features[0]).toMatch(/^payroll-export \| en cours \| .* \| 7 \| 1 · réponses \| /)
    expect(features[1]).toMatch(/^expense-reports \| bloquée \| .* \| 2 · changements demandés, blocage \| /)
    expect(features[9]).toMatch(/^audit-log \| terminée \| 2026-\d\d-\d\d \| .* \| 10 min 00 \| 0,80 \$ · 5,00 AIC$/)
    expect(
      await grid(page, 'Features')
        .getByRole('row')
        .filter({ hasText: 'expense-reports' })
        .locator('[title]')
        .getAttribute('title'),
    ).toBe('changements demandés · sur 01 · 2026-10-31\nblocage · sur 02 · 2026-11-03')
    expect(await page.getByText('1 feature écartée : ses records n’ont pas pu être lus').count()).toBe(1)

    expect(await textOf(page, 'Interventions humaines')).toContain(
      'Ces chiffres ne comptent que les interventions humaines que les records gardent',
    )
    expect(await grid(page, 'Interventions').getByRole('columnheader').allInnerTexts()).toEqual([
      'Date (UTC)',
      'Intervention',
      'Étape',
      'Ticket',
      'Feature',
      'Clé du tracker',
      'Titre',
      'Version de la factory',
    ])
    expect((await rowsOf(page, 'Interventions'))[4]).toBe(
      '2026-10-11 09:00 | relance | inconnu | 02 | time-off-balance | LEAVE-1 | Show the time-off balance | 0.1.0 a1b2c3d',
    )

    const trend = region(page, 'Interventions dans le temps')
    expect(await trend.getByRole('radiogroup', { name: 'Granularité' }).getByRole('radio').allInnerTexts()).toEqual([
      'Semaine',
      'Mois',
    ])
    expect(await textOf(page, 'Versions de la factory')).toContain(
      'Les chiffres d’une version de la factory à côté de la version d’avant Version',
    )
    expect(await grid(page, 'Avant et après la version').getByRole('columnheader').allInnerTexts()).toEqual([
      'Chiffre',
      'Avant · 0.1.0 a1b2c3d',
      'Après · 0.2.0 e4f5a6b',
    ])
    expect((await rowsOf(page, 'Avant et après la version'))[3]).toBe(
      'Taux de premier passage | 60 % · 3 sur 5 tickets livrés sans que personne n’intervienne | 89 % · 8 sur 9 tickets livrés sans que personne n’intervienne',
    )
    expect(await textOf(page, 'Coût par étape')).toContain('implement 9,50 $ validate 2,00 $')
    await region(page, 'Coût par étape').getByRole('radio', { name: 'Crédits IA' }).click()
    await expect.poll(() => textOf(page, 'Coût par étape')).toContain('implement 30,00 AIC spec 12,00 AIC')
    expect(await textOf(page, 'Temps par étape')).toContain('Le temps passé dans chaque étape')
  }, 60_000)

  it('shows the Steps tab in French: the profile, the outcome legend and the pipeline flow', async () => {
    const page = await open('/project/steps', { locale: 'fr-CA', all: 'Tout' })
    await waitForRows(page, { table: 'Profil des étapes', count: 4 })
    expect(await grid(page, 'Profil des étapes').getByRole('columnheader').allInnerTexts()).toEqual([
      'Étape',
      'Runs',
      'Durée médiane',
      'Tokens en entrée',
      'Tokens en sortie',
      'Coût (USD)',
      'Coût (crédits IA)',
      'Issue',
      'Interventions',
      'Modèles',
    ])
    expect((await rowsOf(page, 'Profil des étapes'))[0]).toBe(
      'implement | 12 | 4 min 00 | 420k tok | 90k tok | 9,50 $ | 30,00 AIC | ✓ 75 %↻ 15 %✗ 10 % | 4 | claude-opus-5-5',
    )
    expect(
      (await page.getByRole('list', { name: 'Légende des issues' }).getByRole('listitem').allInnerTexts()).map(spaced),
    ).toEqual(['✓ réussi du premier coup', '↻ réussi après une relance', '✗ pas réussi'])
    const flow = region(page, 'Flux du pipeline')
    expect(spaced(await flow.locator('[data-step="implement"]').innerText())).toBe(
      'implement deep · high 12 runs médiane 4 min 00 ✓ 75 % ↻ 15 % ✗ 10 %',
    )
    expect(
      await flow
        .locator('[data-step="implement"]')
        .getByRole('img', {
          name: '75 % réussi du premier coup, 15 % réussi après une relance, 10 % pas réussi',
        })
        .count(),
    ).toBe(1)
    expect(await flow.locator('[data-step="implement"]').getByRole('img', { name: 'étape IA' }).count()).toBe(1)
    expect(spaced(await flow.locator('[data-step="research"]').innerText())).toBe('research aucun run')
    expect(await textOf(page, 'Flux du pipeline')).toContain('feature une fois par feature')
    await flow.getByRole('radiogroup', { name: 'Pipeline' }).getByRole('radio', { name: 'quick' }).click()
    await expect.poll(() => textOf(page, 'Flux du pipeline')).toContain('ticket une fois par ticket aucune étape')
  }, 60_000)

  it('shows the Configuration tab in French, the adapters, pipelines, step identifiers and kinds keeping their own names', async () => {
    const page = await open('/project/config', { locale: 'fr-CA' })
    const config = region(page, 'Configuration')
    await page.locator('.diagram svg').first().waitFor({ timeout: TIMEOUT_MS })
    expect(await page.getByRole('term').allInnerTexts()).toEqual(['TRACKER', 'FORGE', 'RUNNER', 'RECORDS', 'TELEMETRY'])
    expect((await page.getByRole('definition').allInnerTexts()).slice(0, 5)).toEqual([
      '–',
      'github',
      'local',
      'branch',
      'jsonl',
    ])
    expect(await config.getByRole('radiogroup', { name: 'Pipeline' }).getByRole('radio').allInnerTexts()).toEqual([
      'full (par défaut)',
      'quick',
    ])
    expect(await textOf(page, 'Amont')).toContain('Les étapes qu’une feature passe une fois')
    expect(await page.getByRole('list', { name: 'Étapes amont' }).getByRole('listitem').count()).toBe(5)
    expect(await textOf(page, 'Graphe ticket')).toContain('✨ implement')
    expect(
      (await page.getByRole('list', { name: 'Types d’étape' }).getByRole('listitem').allInnerTexts()).map(spaced),
    ).toEqual(['✨ étape IA', '💻 étape commande', '👤 étape humaine'])
    expect(await grid(page, 'Étapes').getByRole('columnheader').allInnerTexts()).toEqual([
      'Étape',
      'Graphe',
      'Type',
      'Harness',
      'Modèle',
      'Effort',
      'Tentatives max',
      'Prompt, skill ou commande',
      'Périmètre',
    ])
    expect(await rowsOf(page, 'Étapes')).toEqual([
      'implement | ticket | agent | claude-code | deep | high | 3 | no params | packages/**',
      'validate | ticket | agent | claude-code | balanced | – | 2 | free text | –',
      'checks | ticket | command | – | – | – | 3 | pnpm test | –',
      'spec-review | amont | gate | – | – | – | – | – | –',
    ])
  }, 60_000)

  it('switches the project page between English and French from the header, the tab and filters kept', async () => {
    const page = await open('/project/steps', { locale: 'en', all: 'All' })
    await waitForRows(page, { table: 'Steps profile', count: 4 })
    expect(await page.getByText('13 features · 80 attempts · 33 / 37 tickets delivered').count()).toBe(1)
    await page.getByLabel('State', { exact: true }).selectOption('done')
    await waitForRows(page, { table: 'Steps profile', count: 4 })

    await page.getByRole('banner').getByRole('radio', { name: 'Français' }).click()

    await page.getByRole('heading', { name: 'Projet', exact: true }).waitFor({ timeout: TIMEOUT_MS })
    expect(new URL(page.url()).pathname).toBe('/project/steps')
    expect(await page.getByRole('tab', { name: 'Étapes', exact: true }).getAttribute('aria-selected')).toBe('true')
    expect(await page.getByLabel('État', { exact: true }).inputValue()).toBe('done')
    expect(await page.getByRole('radio', { name: 'Tout', exact: true }).isChecked()).toBe(true)
    expect(await grid(page, 'Profil des étapes').count()).toBe(1)

    await page.getByRole('banner').getByRole('radio', { name: 'English' }).click()

    await page.getByRole('heading', { name: 'Project', exact: true }).waitFor({ timeout: TIMEOUT_MS })
    expect(await grid(page, 'Steps profile').count()).toBe(1)
  }, 60_000)

  it('names the export menu in each language and asks the same export in both', async () => {
    const page = await open('/project', { locale: 'en', all: 'All' })
    await waitForRows(page, { table: 'Features', count: 13 })
    await page.getByRole('button', { name: 'Export', exact: true }).click()
    expect(await menuItems(page, 'Export')).toEqual(['Interventions, CSV', 'Interventions, HTML page'])
    await page.keyboard.press('Escape')
    const csv = await exported(page, { button: 'Export', item: 'Interventions, CSV' })
    const html = await exported(page, { button: 'Export', item: 'Interventions, HTML page' })

    await page.getByRole('banner').getByRole('radio', { name: 'Français' }).click()

    await page.getByRole('button', { name: 'Exporter', exact: true }).click()
    expect(await menuItems(page, 'Exporter')).toEqual(['Interventions, CSV', 'Interventions, page HTML'])
    await page.keyboard.press('Escape')
    expect(new URL(csv).pathname).toBe('/api/project/interventions.csv')
    expect(new URL(html).pathname).toBe('/api/project/interventions.html')
    expect(await exported(page, { button: 'Exporter', item: 'Interventions, CSV' })).toBe(csv)
    expect(await exported(page, { button: 'Exporter', item: 'Interventions, page HTML' })).toBe(html)
  }, 60_000)
})
