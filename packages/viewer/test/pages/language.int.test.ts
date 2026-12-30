import { cpSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { type Browser, chromium, type Page } from 'playwright'
import { afterEach, describe, expect, it } from 'vitest'
import { serveFixture } from '#viewer/screenshots/fixture-server.ts'
import type { Actions } from '#viewer/shared/actions.ts'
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
    source = FIXTURE,
  }: { locale: string; stored?: string; blocked?: boolean; actions?: Partial<Actions>; source?: string },
): Promise<{ page: Page; url: string }> {
  const served = await serveFixture({ source, dist: DIST, ...(actions && { actions }) })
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
