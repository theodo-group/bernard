import { appendFileSync, cpSync, existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { stampLine } from '@bernard/telemetry/log-stamp'
import { tempFolder } from '@bernard/testing/temp-folder'
import { type Browser, chromium, type Page } from 'playwright'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { type FixtureOptions, serveFixture } from '#viewer/screenshots/fixture-server.ts'
import type { Language } from '#viewer/src/i18n/languages.ts'
import { skipsBrowserTests } from '#viewer/test/browser.ts'
import { newPage } from '#viewer/test/helpers.ts'

const repo = join(import.meta.dirname, '..', '..', '..', '..')
const FIXTURE = join(repo, 'fixtures', 'viewer-run')
const DIST = join(repo, 'dist', 'viewer')
const LATER = '20261104-091500'
const TIMEOUT_MS = 15_000

let dir: string
let browser: Browser | undefined
let close: (() => void) | undefined

beforeEach(() => {
  dir = tempFolder('bernard-attempt-page-')
})

afterEach(async () => {
  await browser?.close()
  browser = undefined
  close?.()
  close = undefined
  rmSync(dir, { recursive: true, force: true })
})

async function open({
  path,
  locale,
  ...options
}: { path: string; locale: Language } & Omit<FixtureOptions, 'dist'>): Promise<{ page: Page; fixture: string }> {
  const served = await serveFixture({ ...options, dist: DIST })
  close = served.close
  browser = await chromium.launch()
  const page = await newPage(browser, { locale })
  await page.goto(`${served.url}${path}`)
  return { page, fixture: served.fixture }
}

const line = (value: unknown) => JSON.stringify(value)

const launched = (id: string, { agent, task }: { agent: string; task: string }) =>
  line({
    type: 'assistant',
    message: { content: [{ type: 'tool_use', id, name: 'Agent', input: { subagent_type: agent, description: task } }] },
  })

const completed = (id: string) =>
  line({
    type: 'user',
    message: { content: [{ type: 'tool_result', tool_use_id: id }] },
    tool_use_result: { status: 'completed', totalTokens: 1200, totalDurationMs: 3400, totalToolUseCount: 5 },
  })

const finding = (reviewer: string, { severity, line: at }: { severity: string; line: number }) => ({
  reviewer,
  severity,
  category: 'standards',
  file: 'src/reports/list.ts',
  line: at,
  rule: null,
  finding: `The list repeats itself on line ${at}.`,
  fix: 'Fix it.',
})

const REVIEW = {
  bundle: 'tmp/factory/review/ticket-01.bundle.md',
  reviewers: [
    { reviewer: 'review-quality', files: 16, reviewed: 16 },
    { reviewer: 'review-security-bugs', files: 16, reviewed: 14 },
    { reviewer: 'review-tests', files: 16, reviewed: 0 },
  ],
  findings: [
    finding('review-quality', { severity: 'minor', line: 1 }),
    finding('review-security-bugs', { severity: 'blocking', line: 2 }),
    finding('review-security-bugs', { severity: 'nit', line: 3 }),
    finding('review-security-bugs', { severity: 'nit', line: 4 }),
  ],
  counts: { blocking: 1, major: 0, minor: 1, nit: 2 },
}

function withReviewAndSubagent() {
  const copy = join(dir, 'review')
  cpSync(FIXTURE, copy, { recursive: true })
  const events = join(copy, LATER, 'events.jsonl')
  const edited = readFileSync(events, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((text) => JSON.parse(text))
    .map((e) =>
      e.type === 'step.end' && e.where === 'ticket-01' && e.step === 'code-review' ? { ...e, handoff: REVIEW } : e,
    )
    .map((e) => JSON.stringify(e))
  writeFileSync(events, `${edited.join('\n')}\n`)
  const attempts = join(copy, LATER, 'attempts', 'ticket-01')
  const reviewers = ['review-quality', 'review-security-bugs', 'review-tests']
  writeFileSync(
    join(attempts, 'code-review-1.jsonl'),
    `${reviewers.flatMap((agent) => [launched(agent, { agent, task: agent }), completed(agent)]).join('\n')}\n`,
  )
  writeFileSync(
    join(attempts, 'implement-1.jsonl'),
    `${[launched('x', { agent: 'Explore', task: 'Find the report model' }), completed('x')].join('\n')}\n`,
  )
  return copy
}

const TEXTS = {
  en: {
    title: 'Sessions',
    description: 'Each attempt of a step, in its session or its command. A row opens its log.',
    table: 'Sessions of the run',
    columns: ['Start', 'Run', 'Ticket', 'Step', 'Result', 'Why', 'Duration', 'Before', 'After', 'Usage'],
    result: 'Result',
    results: ['all', 'failures', 'running'],
    meta: ['environment', 'supervisor', 'start', 'duration', 'usage', 'measured by'],
    views: 'Views of the session',
    tabs: ['Log', 'Handoff', 'Decisions0'],
    search: 'Search the log',
    kinds: 'Kinds of lines',
    kindButtons: ['text 2', 'Read 2', 'Edit 1', 'Bash 1'],
    shown: '2 lines of 6',
    oneShown: '1 line of 6',
    noMatch: 'No line matches these filters.',
    review: 'Findings of the review by speciality',
    reviewRows: [
      ['Speciality', 'blocking', 'major', 'minor', 'nit'],
      ['Quality', '·', '·', '1', '·'],
      ['Security & bugs14/16 files', '1', '·', '·', '2'],
      ['Tests', 'No report returned: nothing was reviewed, which does not mean nothing was found.'],
      ['Total', '1', '·', '1', '2'],
    ],
    findings: [
      '1 minor finding from Quality',
      '1 blocking finding from Security & bugs',
      '2 nit findings from Security & bugs',
    ],
    subagents: 'Subagents of the session',
    subagentRows: [
      ['Subagent', 'Task', 'Status', 'Tokens', 'Duration', 'Wrote'],
      ['Explore', 'Find the report model', 'completed', '1k tok', '3 s', ''],
    ],
    raw: 'Raw JSON',
    rawRegion: 'Handoff as raw JSON',
    headings: [
      'criteria2 items',
      'findingsFrom',
      'verdicts',
      'checks',
      'pullRequest',
      'sources',
      'reviews1 item',
      'pages2 items',
    ],
    folded: 'tests, row 1: 2 items',
    yes: 'yes',
  },
  fr: {
    title: 'Sessions',
    description: 'Chaque tentative d’une étape, dans sa session ou sa commande. Une ligne ouvre son log.',
    table: 'Sessions du run',
    columns: ['Début', 'Run', 'Ticket', 'Étape', 'Résultat', 'Pourquoi', 'Durée', 'Avant', 'Après', 'Usage'],
    result: 'Résultat',
    results: ['tous', 'échecs', 'en cours'],
    meta: ['environnement', 'superviseur', 'début', 'durée', 'usage', 'mesure'],
    views: 'Vues de la session',
    tabs: ['Log', 'Handoff', 'Décisions0'],
    search: 'Chercher dans le log',
    kinds: 'Types de lignes',
    kindButtons: ['texte 2', 'Read 2', 'Edit 1', 'Bash 1'],
    shown: '2 lignes sur 6',
    oneShown: '1 ligne sur 6',
    noMatch: 'Aucune ligne pour ces filtres.',
    review: 'Findings de la revue par spécialité',
    reviewRows: [
      ['Spécialité', 'blocking', 'major', 'minor', 'nit'],
      ['Qualité', '·', '·', '1', '·'],
      ['Sécurité & bugs14/16 fichiers', '1', '·', '·', '2'],
      ['Tests', 'Aucun rapport rendu : rien n’a été revu, ce qui ne veut pas dire rien trouvé.'],
      ['Total', '1', '·', '1', '2'],
    ],
    findings: [
      '1 finding minor de Qualité',
      '1 finding blocking de Sécurité & bugs',
      '2 findings nit de Sécurité & bugs',
    ],
    subagents: 'Subagents de la session',
    subagentRows: [
      ['Subagent', 'Tâche', 'Statut', 'Tokens', 'Durée', 'A écrit'],
      ['Explore', 'Find the report model', 'completed', '1k tok', '3 s', ''],
    ],
    raw: 'JSON brut',
    rawRegion: 'Handoff en JSON brut',
    headings: [
      'criteria2 éléments',
      'findingsFrom',
      'verdicts',
      'checks',
      'pullRequest',
      'sources',
      'reviews1 élément',
      'pages2 éléments',
    ],
    folded: 'tests, ligne 1 : 2 éléments',
    yes: 'oui',
  },
} as const

const rowsOf = (table: ReturnType<Page['getByRole']>) =>
  table
    .getByRole('row')
    .evaluateAll((rows) =>
      rows.map((row) => [...row.querySelectorAll('th, td')].map((cell) => (cell.textContent ?? '').trim())),
    )

const metaLabels = (page: Page) =>
  page
    .getByRole('dialog')
    .locator('span.uppercase')
    .evaluateAll((labels) => labels.map((label) => label.textContent))

describe.skipIf(skipsBrowserTests).each(['en', 'fr'] as const)('the attempt page and its drawer in %s', (locale) => {
  const texts = TEXTS[locale]

  it('shows the sessions table, its filters and its columns in the language', async () => {
    const { page } = await open({ source: FIXTURE, path: '/features/expense-reports/attempts', locale })
    const table = page.getByRole('grid', { name: texts.table })
    await table.waitFor({ timeout: TIMEOUT_MS })
    expect(await page.getByText(texts.title, { exact: true }).count()).toBe(1)
    expect(await page.getByText(texts.description).count()).toBe(1)
    expect(await table.getByRole('columnheader').allInnerTexts()).toEqual(texts.columns)
    const results = page.getByRole('radiogroup', { name: texts.result })
    expect(await results.getByRole('radio').allInnerTexts()).toEqual(texts.results)
  }, 60_000)

  it('names the drawer’s facts, tabs and log filters in the language, and leaves the log lines as written', async () => {
    const { page } = await open({
      source: FIXTURE,
      path: `/features/expense-reports?run=${LATER}&attempt=${LATER}/ticket-01/implement-1`,
      locale,
    })
    const dialog = page.getByRole('dialog')
    await dialog
      .getByText('I read the ticket and the plan before touching the report model.')
      .waitFor({ timeout: TIMEOUT_MS })
    expect(await metaLabels(page)).toEqual(texts.meta)
    const views = dialog.getByRole('tablist', { name: texts.views })
    expect((await views.getByRole('tab').allInnerTexts()).map((tab) => tab.replaceAll(/\s/g, ''))).toEqual(texts.tabs)
    expect(await dialog.getByRole('searchbox', { name: texts.search }).getAttribute('placeholder')).toBe(texts.search)
    const kinds = dialog.getByRole('group', { name: texts.kinds })
    expect(await kinds.getByRole('button').allInnerTexts()).toEqual(texts.kindButtons)

    await kinds.getByRole('button').first().click()
    await dialog.getByRole('status').getByText(texts.shown).waitFor({ timeout: TIMEOUT_MS })
    await dialog.getByRole('searchbox').fill('no such text')
    await dialog.getByRole('status').getByText(texts.noMatch).waitFor({ timeout: TIMEOUT_MS })
    await dialog.getByRole('searchbox').fill('')
    await kinds.getByRole('button').first().click()
    await kinds.getByRole('button', { name: 'Bash 1' }).click()
    await dialog.getByRole('status').getByText(texts.oneShown).waitFor({ timeout: TIMEOUT_MS })
  }, 60_000)

  it('shows a code review’s findings per speciality, their tooltips’ names and its lost report in the language', async () => {
    const { page } = await open({
      source: withReviewAndSubagent(),
      path: `/features/expense-reports?run=${LATER}&attempt=${LATER}/ticket-01/code-review-1`,
      locale,
    })
    const table = page.getByRole('dialog').getByRole('grid', { name: texts.review })
    await table.getByRole('row').nth(4).waitFor({ timeout: TIMEOUT_MS })
    expect(await rowsOf(table)).toEqual(texts.reviewRows)
    for (const name of texts.findings) {
      expect(await table.getByRole('button', { name, exact: true }).count()).toBe(1)
    }
  }, 60_000)

  it('shows the subagents of a session in the language, their names and tasks as written', async () => {
    const { page } = await open({
      source: withReviewAndSubagent(),
      path: `/features/expense-reports?run=${LATER}&attempt=${LATER}/ticket-01/implement-1`,
      locale,
    })
    const table = page.getByRole('dialog').getByRole('grid', { name: texts.subagents })
    await table.getByRole('row').nth(1).waitFor({ timeout: TIMEOUT_MS })
    expect(await rowsOf(table)).toEqual(texts.subagentRows)
  }, 60_000)

  it('shows a handoff’s sizes, folded parts and flags in the language, and its keys and values as written', async () => {
    const { page } = await open({
      source: FIXTURE,
      path: `/features/expense-reports?run=${LATER}&attempt=${LATER}/ticket-02/implement-1`,
      locale,
    })
    const dialog = page.getByRole('dialog')
    await dialog.getByRole('tab', { name: 'Handoff' }).click({ timeout: TIMEOUT_MS })
    const handoff = dialog.getByRole('region', { name: 'Handoff', exact: true })
    const criteria = handoff.getByRole('table', { name: 'criteria' })
    await criteria.waitFor({ timeout: TIMEOUT_MS })
    expect(await criteria.getByRole('columnheader').allInnerTexts()).toEqual(['criterion', 'tests'])
    const headings = handoff.getByRole('heading', { level: 3 })
    expect(await headings.evaluateAll((all) => all.map((heading) => heading.textContent))).toEqual(texts.headings)
    expect(await handoff.getByRole('definition').nth(1).innerText()).toContain(texts.yes)
    const tests = 'src/reports/submit.test.ts › notifies the approver'
    await criteria.getByRole('button', { name: texts.folded, exact: true }).click()
    await handoff.getByText(tests).waitFor({ timeout: TIMEOUT_MS })

    await dialog.getByText(texts.raw, { exact: true }).click()
    await dialog.getByRole('region', { name: texts.rawRegion }).waitFor({ timeout: TIMEOUT_MS })
  }, 60_000)
})

const LIVE_LINE = 'The payroll export now rounds each total.'

function liveLog(fixture: string) {
  const log = readdirSync(fixture)
    .map((run) => join(fixture, run, 'attempts', 'ticket-06', 'implement-1.log'))
    .find((path) => existsSync(path))
  if (log === undefined) {
    throw new Error('the live attempt has no log in the fixture')
  }
  return log
}

describe.skipIf(skipsBrowserTests)('the log of a live attempt across a language switch', () => {
  it('keeps the kinds picked and follows the lines written after the switch, counted in the new language', async () => {
    const { page, fixture } = await open({ source: FIXTURE, path: '/', running: true, locale: 'en' })
    await page.getByRole('link', { name: /implement #1/ }).click({ timeout: TIMEOUT_MS })
    const dialog = page.getByRole('dialog')
    await dialog.getByText('I read the plan before touching the payroll model.').waitFor({ timeout: TIMEOUT_MS })
    const text = dialog.getByRole('button', { name: 'text 1' })
    await text.click()
    await dialog.getByRole('status').getByText('1 line of 3').waitFor({ timeout: TIMEOUT_MS })

    await page.getByRole('radio', { name: 'Français', includeHidden: true }).dispatchEvent('click')

    await expect.poll(() => page.evaluate(() => document.documentElement.lang), { timeout: TIMEOUT_MS }).toBe('fr')
    await dialog.getByRole('status').getByText('1 ligne sur 3').waitFor({ timeout: TIMEOUT_MS })
    expect(await dialog.getByRole('button', { name: 'texte 1' }).getAttribute('aria-pressed')).toBe('true')

    appendFileSync(liveLog(fixture), `${stampLine(LIVE_LINE)}\n`)

    await dialog.getByText(LIVE_LINE).waitFor({ timeout: TIMEOUT_MS })
    await dialog.getByRole('status').getByText('2 lignes sur 4').waitFor({ timeout: TIMEOUT_MS })
    expect(await dialog.getByText('Read', { exact: true }).count()).toBe(0)
  }, 60_000)
})
