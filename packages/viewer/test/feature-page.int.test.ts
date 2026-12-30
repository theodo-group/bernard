import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { FeatureName } from '@bernard/contracts/ids'
import type { Waiting } from '@bernard/contracts/record/snapshot'
import { jsonlTelemetry } from '@bernard/telemetry/jsonl'
import type { DrivenFeature } from '@bernard/telemetry/runs/summary'
import { tempFolder } from '@bernard/testing/temp-folder'
import { type Browser, chromium, type Locator, type Page } from 'playwright'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { type FixtureOptions, freePort, REFUSING_ACTIONS, serveFixture } from '#viewer/screenshots/fixture-server.ts'
import { serveViewer } from '#viewer/server/serve.ts'
import type { Actions } from '#viewer/shared/actions.ts'
import { skipsBrowserTests } from './browser.ts'

const repo = join(import.meta.dirname, '..', '..', '..')
const FIXTURE = join(repo, 'fixtures', 'viewer-run')
const DIST = join(repo, 'dist', 'viewer')
const EARLIER = '20261103-141000'
const LATER = '20261104-091500'
const TIMEOUT_MS = 15_000

let dir: string
let browser: Browser | undefined
let close: (() => void) | undefined

beforeEach(() => {
  dir = tempFolder('bernard-feature-page-')
})

afterEach(async () => {
  await browser?.close()
  browser = undefined
  close?.()
  close = undefined
  rmSync(dir, { recursive: true, force: true })
})

const open = (source: string, path: string) => openWith({ source, path })

async function openWith({ path, ...options }: { path: string } & Omit<FixtureOptions, 'dist'>): Promise<Page> {
  const served = await serveFixture({ ...options, dist: DIST })
  close = served.close
  browser = await chromium.launch()
  const page = await browser.newPage({ locale: 'en-US', timezoneId: 'UTC' })
  await page.goto(`${served.url}${path}`)
  return page
}

const selectTrigger = (page: Page) => page.getByRole('button', { name: /Run/ })

type Resume = { ticket?: string | undefined; event: unknown }

function recordingResume() {
  const resumes: Resume[] = []
  const actions: Partial<Actions> = {
    resume: ({ ticket, event }) => {
      resumes.push({ ticket, event })
      return Promise.resolve({ refused: 'refused', why: 'refused' })
    },
  }
  return { resumes, actions }
}

function copyOfFixture(name: string) {
  const copy = join(dir, name)
  cpSync(FIXTURE, copy, { recursive: true })
  return copy
}

function withEditedEvents(name: string, edit: (lines: string[]) => string[]) {
  const copy = copyOfFixture(name)
  const events = join(copy, LATER, 'events.jsonl')
  const lines = readFileSync(events, 'utf8').split('\n').filter(Boolean)
  writeFileSync(events, [...edit(lines), ''].join('\n'))
  return copy
}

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

const OTHER_FEATURE_RUN = '20261106-120000'

/** The fixture, a second chain of expense-reports that resumes nothing, and the newest run, of another feature. */
function withSecondChain() {
  const copy = copyOfFixture('fixture')
  const second = join(copy, '20261105-100000')
  cpSync(join(copy, EARLIER), second, { recursive: true })
  writeFileSync(
    join(second, 'run.json'),
    JSON.stringify({ feature: 'expense-reports', command: 'run', pid: 4, startedAt: '2026-11-05T10:00:00.000Z' }),
  )
  const other = join(copy, OTHER_FEATURE_RUN)
  cpSync(join(copy, EARLIER), other, { recursive: true })
  writeFileSync(
    join(other, 'run.json'),
    JSON.stringify({ feature: 'payroll-export', command: 'run', pid: 5, startedAt: '2026-11-06T12:00:00.000Z' }),
  )
  return copy
}

function withRetryingTicket({ retrySteps }: { retrySteps?: string[] }) {
  const copy = copyOfFixture('retrying')
  const snapshots = join(copy, LATER, 'snapshots')
  const waiting = { on: 'retry', step: 'implement', error: 'tests red', ...(retrySteps && { retrySteps }) }
  const ticket = JSON.parse(readFileSync(join(snapshots, 'ticket-02.json'), 'utf8'))
  writeFileSync(join(snapshots, 'ticket-02.json'), JSON.stringify({ ...ticket, waiting }))
  return copy
}

const INTERRUPTED = '20261105-100000'

/** The second chain of expense-reports, its run left with no `run.end`: nothing ended it and it has gone silent. */
function withInterruptedHead() {
  const copy = withSecondChain()
  const trace = join(copy, INTERRUPTED, 'events.jsonl')
  writeFileSync(
    trace,
    readFileSync(trace, 'utf8')
      .split('\n')
      .filter((line) => !line.includes('"run.end"'))
      .join('\n'),
  )
  return copy
}

describe.skipIf(skipsBrowserTests)("the feature's page", () => {
  it('lists the runs of its feature in the select, a second chain included, and no run of another feature', async () => {
    const page = await open(withSecondChain(), '/features/expense-reports')
    await selectTrigger(page).waitFor({ timeout: TIMEOUT_MS })
    await selectTrigger(page).click()
    const options = await page.getByRole('option').allInnerTexts()
    expect(options).toHaveLength(4)
    expect(options[0]).toContain('dernier run')
    expect(options[1]).toContain('20261105-100000')
    expect(options[2]).toContain('20261104-091500')
    expect(options[2]).toContain('reprise')
    expect(options[3]).toContain(EARLIER)
    expect(options.join(' ')).not.toContain(OTHER_FEATURE_RUN)
  }, 60_000)

  it('names who started each run in the select, and inconnu for a run that names no one', async () => {
    const source = withSecondChain()
    const file = join(source, LATER, 'run.json')
    writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, 'utf8')), startedBy: 'Alice' }))
    const page = await open(source, '/features/expense-reports')
    await selectTrigger(page).waitFor({ timeout: TIMEOUT_MS })
    await selectTrigger(page).click()
    const options = await page.getByRole('option').allInnerTexts()
    expect(options[2]).toContain(LATER)
    expect(options[2]).toContain('Alice')
    expect(options[3]).toContain(EARLIER)
    expect(options[3]).toContain('inconnu')
  }, 60_000)

  it('shows a picked run alone at its own URL, with a banner leading to the feature’s page', async () => {
    const page = await open(FIXTURE, `/features/expense-reports?run=${EARLIER}`)
    const banner = page.getByRole('link', { name: `Repris par ${LATER} →` })
    await banner.waitFor({ timeout: TIMEOUT_MS })
    expect(new URL(page.url()).search).toBe(`?run=${EARLIER}`)
    await page.getByText('Les tickets apparaissent une fois l’étape tickets passée.').waitFor()
    expect(await page.getByText('Create and list expense reports').count()).toBe(0)
    await banner.click()
    await page.getByText('Create and list expense reports').waitFor({ timeout: TIMEOUT_MS })
    const url = new URL(page.url())
    expect(url.pathname).toBe('/features/expense-reports')
    expect(url.search).toBe('')
  }, 60_000)

  const headerStat = (page: Page, label: string) =>
    page.locator('dl > div').filter({ has: page.locator('dt', { hasText: new RegExp(`^${label}$`) }) })

  it('shows the run’s peak of memory in its header, with its method, as an upper bound', async () => {
    const page = await open(FIXTURE, '/features/expense-reports')
    const peak = headerStat(page, 'pic mémoire')
    await expect
      .poll(() => peak.locator('dd').textContent(), { timeout: TIMEOUT_MS })
      .toBe('1.3 GB local · linux · pss-smapsupper bound: attempts rarely peak together')
  }, 60_000)

  it('words the peak of memory only under its own stat in the header of a measured run, not in its usage', async () => {
    const page = await open(FIXTURE, '/features/expense-reports')
    await headerStat(page, 'pic mémoire').waitFor({ timeout: TIMEOUT_MS })
    expect(await headerStat(page, 'usage').locator('dd').textContent()).not.toContain('peak')
  }, 60_000)

  it('shows no peak of memory in the header of a run recorded before machine usage, and its usage as before', async () => {
    const page = await open(FIXTURE, `/features/expense-reports?run=${EARLIER}`)
    await page.getByText('Le run s’est arrêté sans livrer la feature').waitFor({ timeout: TIMEOUT_MS })
    await expect
      .poll(() => headerStat(page, 'usage').locator('dd').textContent(), { timeout: TIMEOUT_MS })
      .toBe('63k tok · $0.86')
    expect(await headerStat(page, 'pic mémoire').count()).toBe(0)
    expect(await page.getByText('upper bound: attempts rarely peak together').count()).toBe(0)
  }, 60_000)

  it('shows an attempt’s CPU time and peak of memory in its drawer, with the method that measured them', async () => {
    const page = await open(FIXTURE, `/features/expense-reports?attempt=${LATER}/ticket-01/implement-1`)
    const meta = (label: string) =>
      page.locator('span.flex-col').filter({ has: page.locator('span', { hasText: new RegExp(`^${label}$`) }) })
    await expect
      .poll(() => meta('usage').locator('span.tabular-nums').textContent(), { timeout: TIMEOUT_MS })
      .toBe('82k tok · $1.65 · 1 min 36 CPU · peak 1.2 GB')
    expect(await meta('mesure').locator('span.tabular-nums').textContent()).toBe('local · linux · pss-smaps')
  }, 60_000)

  const retryingTicket = async () => {
    const { resumes, actions } = recordingResume()
    const page = await openWith({
      source: withRetryingTicket({ retrySteps: ['plan', 'implement'] }),
      path: '/features/expense-reports',
      actions,
    })
    return { page, resumes }
  }

  it('sends a plain retry when Relancer is pressed alone on a ticket that can be retried from steps', async () => {
    const { page, resumes } = await retryingTicket()
    await page.getByRole('button', { name: 'Relancer', exact: true }).click({ timeout: TIMEOUT_MS })
    await expect.poll(() => resumes, { timeout: TIMEOUT_MS }).toEqual([{ ticket: '02', event: { type: 'retry' } }])
  }, 60_000)

  it('sends a retry from the step picked in Relancer depuis…', async () => {
    const { page, resumes } = await retryingTicket()
    await page.getByRole('button', { name: 'Relancer depuis…' }).click({ timeout: TIMEOUT_MS })
    await page.getByRole('menuitem', { name: 'plan' }).click({ timeout: TIMEOUT_MS })
    await expect
      .poll(() => resumes, { timeout: TIMEOUT_MS })
      .toEqual([{ ticket: '02', event: { type: 'retry', from: 'plan' } }])
  }, 60_000)

  it('offers no Relancer depuis… on a ticket waiting on a retry with no step to retry from', async () => {
    const page = await openWith({ source: withRetryingTicket({}), path: '/features/expense-reports' })
    await page.getByRole('button', { name: 'Relancer', exact: true }).waitFor({ timeout: TIMEOUT_MS })
    expect(await page.getByRole('button', { name: 'Relancer depuis…' }).count()).toBe(0)
  }, 60_000)

  it('offers no Relancer depuis… on the feature’s own wait on a retry', async () => {
    const copy = copyOfFixture('feature-retry')
    const file = join(copy, LATER, 'snapshots', 'feature.json')
    const feature = JSON.parse(readFileSync(file, 'utf8'))
    writeFileSync(
      file,
      JSON.stringify({ ...feature, waiting: { on: 'retry', step: 'tickets', reason: 'down', retrySteps: ['plan'] } }),
    )
    const page = await openWith({ source: copy, path: '/features/expense-reports' })
    await page.getByRole('button', { name: 'Relancer', exact: true }).waitFor({ timeout: TIMEOUT_MS })
    expect(await page.getByRole('button', { name: 'Relancer depuis…' }).count()).toBe(0)
  }, 60_000)

  it('draws a parallel step as one box, its lanes side by side', async () => {
    const page = await open(FIXTURE, '/features/expense-reports')
    const box = page.locator('[data-parallel="checks"]').first()
    await box.waitFor({ timeout: TIMEOUT_MS })
    const lanes = await box.locator('[data-lanes="checks"] > div').all()
    expect(lanes).toHaveLength(2)
    const [first, second] = await Promise.all(lanes.map((lane) => lane.boundingBox()))
    expect(Math.abs((first?.y ?? 0) - (second?.y ?? 1))).toBeLessThan(1)
    expect(first && second && first.x + first.width <= second.x).toBe(true)
    expect(await lanes[0]?.innerText()).toContain('validate')
    expect(await lanes[1]?.innerText()).toContain('code-review')
    expect(await page.locator('[data-parallel]').count()).toBe(2)
  }, 60_000)

  const icons = (lane: Locator, step: string) =>
    lane
      .locator('div.font-medium', { has: lane.page().getByText(step, { exact: true }) })
      .locator('[aria-label]')
      .evaluateAll((nodes) => nodes.map((node) => node.getAttribute('aria-label')))

  it('shows the kind of each step as an icon with its tooltip label and description', async () => {
    const page = await open(FIXTURE, `/features/expense-reports?run=${LATER}`)
    const featureLane = page.locator('section.lane').first()
    const ticketLane = page.locator('section.lane').nth(1)
    await ticketLane.getByText('validate', { exact: true }).waitFor({ timeout: TIMEOUT_MS })
    expect(await icons(featureLane, 'research')).toEqual(['IA'])
    expect(await icons(featureLane, 'spec')).toEqual(['IA'])
    expect(await icons(featureLane, 'spec-review')).toEqual(['humain'])
    expect(await icons(featureLane, 'plan')).toEqual(['humain'])
    expect(await icons(featureLane, 'tickets')).toEqual(['IA'])
    expect(await icons(ticketLane, 'validate')).toEqual(['commande'])
    expect(await icons(ticketLane, 'human-review')).toEqual(['humain'])
    const tooltipOf = (icon: Locator, { label, description }: { label: string; description: string }) =>
      hoverUntilTooltip(
        icon,
        page.getByRole('tooltip').filter({ hasText: description }).getByText(label, { exact: true }),
      )
    await tooltipOf(featureLane.getByLabel('IA').first(), { label: 'IA', description: 'une IA exécute l’étape' })
    await tooltipOf(ticketLane.getByLabel('commande').first(), {
      label: 'commande',
      description: 'une commande ou un script, sans IA',
    })
    await tooltipOf(
      featureLane.locator('div.font-medium', { has: page.getByText('plan', { exact: true }) }).getByLabel('humain'),
      { label: 'humain', description: 'un humain valide ou mène l’étape' },
    )
  }, 60_000)

  it('sets a command step’s name in monospace, and no other step’s', async () => {
    const page = await open(FIXTURE, `/features/expense-reports?run=${LATER}`)
    const validate = page.locator('section.lane').nth(1).getByText('validate', { exact: true })
    await validate.waitFor({ timeout: TIMEOUT_MS })
    expect(await validate.getAttribute('class')).toContain('font-mono')
    expect(await page.getByText('research', { exact: true }).getAttribute('class')).not.toContain('font-mono')
  }, 60_000)

  it('draws the tickets step once', async () => {
    const page = await open(FIXTURE, `/features/expense-reports?run=${LATER}`)
    const featureLane = page.locator('section.lane').first()
    await featureLane.getByText('tickets', { exact: true }).waitFor({ timeout: TIMEOUT_MS })
    expect(await featureLane.getByText('tickets', { exact: true }).count()).toBe(1)
  }, 60_000)

  it('draws the downstream after the upstream, with its attempts and the ci-fix its ci-red led to as a detour', async () => {
    const request = (step: string, attempt: number) => {
      const base = { feature: 'expense-reports', branch: 'feat/expense-reports', baseBranch: 'main', step, attempt }
      const name = step.split('--')[1] ?? step
      return name === 'publish'
        ? { ...base, command: 'bernard ready-for-review', timeout: 600_000 }
        : { ...base, prompt: { params: {} }, subagents: [], handoff: name }
    }
    const attempt = (step: string, { n, minute, outcome }: { n: number; minute: number; outcome: object }) => [
      {
        at: `2026-11-04T09:${minute}:00.000Z`,
        type: 'step.start',
        where: 'feature',
        attemptId: `feature/${step}-${n}`,
        supervisor: 'none',
        step,
        attempt: n,
        request: request(step, n),
      },
      {
        at: `2026-11-04T09:${minute}:30.000Z`,
        type: 'step.end',
        where: 'feature',
        step,
        attempt: n,
        request: request(step, n),
        outcome,
      },
    ]
    const state = (paths: string, minute: number) => ({
      at: `2026-11-04T09:${minute}:00.000Z`,
      type: 'state',
      actor: 'feature',
      paths,
      view: paths === 'done' ? { state: 'done' } : { state: 'running', step: paths, attempt: 1, crashes: 0 },
    })
    const downstream = [
      state('ready-for-review--describe', 50),
      ...attempt('ready-for-review--describe', { n: 1, minute: 50, outcome: { result: 'passed', decisions: [] } }),
      ...attempt('ready-for-review--publish', {
        n: 1,
        minute: 51,
        outcome: { result: 'failed', failureClass: 'ci-red', error: 'pnpm check is red', decisions: [] },
      }),
      ...attempt('ready-for-review--ci-fix', { n: 1, minute: 52, outcome: { result: 'passed', decisions: [] } }),
      ...attempt('ready-for-review--publish', { n: 2, minute: 53, outcome: { result: 'passed', decisions: [] } }),
      state('done', 54),
    ].map((event) => JSON.stringify(event))
    const copy = withEditedEvents('downstream', (lines) => [...lines.slice(0, -1), ...downstream, lines.at(-1) ?? ''])
    const page = await open(copy, `/features/expense-reports?run=${LATER}`)
    const featureLane = page.locator('section.lane').first()
    await featureLane.getByText('ready-for-review--describe', { exact: true }).waitFor({ timeout: TIMEOUT_MS })
    const text = await featureLane.innerText()
    expect(text.indexOf('tickets')).toBeLessThan(text.indexOf('ready-for-review--describe'))
    expect(text.indexOf('ready-for-review--describe')).toBeLessThan(text.indexOf('ready-for-review--publish'))
    expect(text.indexOf('ready-for-review--publish')).toBeLessThan(text.indexOf('DONE'))
    expect(text.indexOf('détours')).toBeLessThan(text.indexOf('ready-for-review--ci-fix'))
    expect(await featureLane.getByText('ready-for-review--publish', { exact: true }).getAttribute('class')).toContain(
      'font-mono',
    )
    for (const dot of [
      /^ready-for-review--publish #1,/,
      /^ready-for-review--publish #2,/,
      /^ready-for-review--ci-fix #1,/,
    ]) {
      expect(await featureLane.getByLabel(dot).count()).toBe(1)
    }
    expect(await featureLane.getByLabel(/^ready-for-review--publish : tentative #2.*\(2 tentatives\)/).count()).toBe(1)
    expect(await featureLane.getByText('DONE', { exact: true }).getAttribute('class')).toContain('text-success')
  }, 60_000)

  it('draws a tickets command step upstream declares once, as a command with its icon and a monospace name', async () => {
    const copy = withEditedEvents('tickets-command', ([first = '', ...rest]) => {
      const start = JSON.parse(first)
      start.pipeline.upstream.steps.tickets = { command: 'pnpm split', onPass: 'DELIVER', onExhausted: 'BLOCK' }
      return [JSON.stringify(start), ...rest]
    })
    const page = await open(copy, `/features/expense-reports?run=${LATER}`)
    const featureLane = page.locator('section.lane').first()
    await featureLane.getByText('tickets', { exact: true }).waitFor({ timeout: TIMEOUT_MS })
    expect(await featureLane.getByText('tickets', { exact: true }).count()).toBe(1)
    expect(await icons(featureLane, 'tickets')).toEqual(['commande'])
    expect(await featureLane.getByText('tickets', { exact: true }).getAttribute('class')).toContain('font-mono')
  }, 60_000)

  it('draws a parallel step only a failure leads to as a box with its lanes, among the detours', async () => {
    const inChecks = {
      at: '2026-11-04T09:49:00.000Z',
      type: 'state',
      actor: 'ticket-02',
      paths: 'checks.validate.validate.running, checks.code-review.code-review.running',
      view: { state: 'running', step: 'checks', attempt: 1, crashes: 0 },
    }
    const copy = withEditedEvents('parallel-detour', ([first = '', ...rest]) => {
      const start = JSON.parse(first)
      start.pipeline.delivery.graphs.ticket.steps.implement.onPass = 'pull-request'
      start.pipeline.delivery.graphs.ticket.steps['pull-request'].onFail = 'checks'
      return [JSON.stringify(start), ...rest.slice(0, -1), JSON.stringify(inChecks), rest.at(-1) ?? '']
    })
    const page = await open(copy, `/features/expense-reports?run=${LATER}`)
    const box = page.locator('[data-parallel="checks"]').first()
    await box.waitFor({ timeout: TIMEOUT_MS })
    expect(await box.locator('[data-lanes="checks"] > div').count()).toBe(2)
    expect(await page.getByText('détours').count()).toBeGreaterThan(0)
  }, 60_000)

  it('draws a step only an upstream gate’s onChanges leads to as a detour of the feature, after the main path', async () => {
    const inRework = {
      at: '2026-11-04T09:48:48.500Z',
      type: 'state',
      actor: 'feature',
      paths: 'rework',
      view: { state: 'running', step: 'rework', attempt: 1, crashes: 0 },
    }
    const copy = withEditedEvents('upstream-detour', ([first = '', ...rest]) => {
      const start = JSON.parse(first)
      start.pipeline.upstream.steps['spec-review'].onChanges = 'rework'
      start.pipeline.upstream.steps.rework = { prompt: { freeText: true }, onPass: 'spec-review', onExhausted: 'BLOCK' }
      return [JSON.stringify(start), ...rest.slice(0, -1), JSON.stringify(inRework), rest.at(-1) ?? '']
    })
    const page = await open(copy, `/features/expense-reports?run=${LATER}`)
    const featureLane = page.locator('section.lane').first()
    await featureLane.getByText('détours').waitFor({ timeout: TIMEOUT_MS })
    const [, , current, ...drawn] = (await featureLane.innerText()).split('\n')
    expect(current).toBe('rework')
    expect(drawn).toEqual([
      'research',
      'spec',
      'spec-review',
      'plan',
      'tickets',
      'détours',
      'rework',
      'aval, une fois les tickets terminés',
      'ready-for-review--describe',
      'ready-for-review--publish',
      'DONE',
    ])
  }, 60_000)

  it('shows no Reprises card and no banner for a picked run that is its feature’s newest, and keeps its URL', async () => {
    const page = await open(FIXTURE, `/features/expense-reports?run=${LATER}`)
    await selectTrigger(page).filter({ hasText: LATER }).waitFor({ timeout: TIMEOUT_MS })
    await page.getByText('Create and list expense reports').waitFor({ timeout: TIMEOUT_MS })
    expect(await page.getByText('Reprises').count()).toBe(0)
    expect(await page.getByText(/Repris par/).count()).toBe(0)
    expect(new URL(page.url()).search).toBe(`?run=${LATER}`)
  }, 60_000)

  it('shows the banner, leading to the newest chain’s head, on the head of an older chain', async () => {
    const page = await open(withSecondChain(), `/features/expense-reports?run=${LATER}`)
    await page.getByRole('link', { name: 'Repris par 20261105-100000 →' }).waitFor({ timeout: TIMEOUT_MS })
    expect(await page.getByRole('button', { name: /Reprendre/ }).count()).toBe(0)
  }, 60_000)

  it('offers Reprendre, and no Arrêter, on the interrupted head of the newest chain with no process driving it', async () => {
    const page = await open(withInterruptedHead(), `/features/expense-reports?run=${INTERRUPTED}`)
    await page.getByText('interrompu').first().waitFor({ timeout: TIMEOUT_MS })
    await page.getByRole('button', { name: /Reprendre/ }).waitFor({ timeout: TIMEOUT_MS })
    expect(await page.getByRole('button', { name: 'Arrêter' }).count()).toBe(0)
  }, 60_000)

  it('offers Reprendre, and no Arrêter, on the stalled head of the newest chain with no process driving it', async () => {
    const page = await open(withSecondChain(), `/features/expense-reports?run=${INTERRUPTED}`)
    await page.getByRole('button', { name: /Reprendre/ }).waitFor({ timeout: TIMEOUT_MS })
    expect(await page.getByRole('button', { name: 'Arrêter' }).count()).toBe(0)
  }, 60_000)

  it('shows Arrêter on a live run its process drives', async () => {
    const page = await openWith({ source: FIXTURE, path: '/features/payroll-export', running: true })
    await page.getByRole('button', { name: 'Arrêter' }).waitFor({ timeout: TIMEOUT_MS })
  }, 60_000)

  const stopButton = (page: Page) => page.getByRole('button', { name: 'Arrêter' })
  const payrollDriver = {
    feature: 'payroll-export',
    driver: { pid: 2, since: '2026-11-04T10:00:00.000Z' },
    inbox: true,
  }

  it('shows no Arrêter on a live run no process drives', async () => {
    const page = await openWith({
      source: FIXTURE,
      path: '/features/payroll-export',
      actions: { driven: async () => [] },
      running: true,
    })
    await page.getByText('en cours', { exact: true }).first().waitFor({ timeout: TIMEOUT_MS })
    await page.waitForLoadState('networkidle')
    expect(await stopButton(page).count()).toBe(0)
  }, 60_000)

  it('shows no Arrêter on an interrupted run, though a process drives its feature', async () => {
    const page = await openWith({
      source: withInterruptedHead(),
      path: `/features/expense-reports?run=${INTERRUPTED}`,
      actions: { driven: async () => [{ ...payrollDriver, feature: 'expense-reports' }] },
    })
    await page.getByText('interrompu').first().waitFor({ timeout: TIMEOUT_MS })
    await page.waitForLoadState('networkidle')
    expect(await stopButton(page).count()).toBe(0)
  }, 60_000)

  it('shows no Arrêter on an ended run, though a process drives its feature', async () => {
    const page = await openWith({
      source: FIXTURE,
      path: `/features/expense-reports?run=${EARLIER}`,
      actions: { driven: async () => [{ ...payrollDriver, feature: 'expense-reports' }] },
    })
    await page.getByRole('link', { name: `Repris par ${LATER} →` }).waitFor({ timeout: TIMEOUT_MS })
    await page.waitForLoadState('networkidle')
    expect(await stopButton(page).count()).toBe(0)
  }, 60_000)

  it('shows no Arrêter when the viewer has no actions', async () => {
    const page = await openWith({ source: FIXTURE, path: '/features/payroll-export', actions: 'none', running: true })
    await selectTrigger(page).waitFor({ timeout: TIMEOUT_MS })
    await page.waitForLoadState('networkidle')
    expect(await stopButton(page).count()).toBe(0)
  }, 60_000)

  it('keeps Arrêter pending once pressed, and posts the stop of its feature', async () => {
    const stops: string[] = []
    const page = await openWith({
      source: FIXTURE,
      path: '/features/payroll-export',
      actions: {
        stop: ({ feature }) => {
          stops.push(feature)
          return Promise.resolve({ stopped: feature, pid: 2 })
        },
      },
    })
    await stopButton(page).click({ timeout: TIMEOUT_MS })
    await page.locator('button[data-pending="true"]', { hasText: 'Arrêter' }).waitFor({ timeout: TIMEOUT_MS })
    expect(stops).toEqual(['payroll-export'])
  }, 60_000)

  it('shows the refusal of a stop, and lets Arrêter be pressed again', async () => {
    const page = await openWith({
      source: FIXTURE,
      path: '/features/payroll-export',
      actions: {
        stop: () => Promise.resolve({ refused: 'no process drives feature payroll-export', why: 'idle' }),
      },
    })
    await stopButton(page).click({ timeout: TIMEOUT_MS })
    await page.getByRole('alert').getByText('no process drives feature payroll-export').waitFor({ timeout: TIMEOUT_MS })
    expect(await page.locator('button[data-pending="true"]').count()).toBe(0)
  }, 60_000)

  it('keeps Arrêter in line with the run select when its stop is refused', async () => {
    const page = await openWith({
      source: FIXTURE,
      path: '/features/payroll-export',
      actions: {
        stop: () => Promise.resolve({ refused: 'no process drives feature payroll-export', why: 'idle' }),
      },
    })
    await stopButton(page).click({ timeout: TIMEOUT_MS })
    await page.getByRole('alert').waitFor({ timeout: TIMEOUT_MS })
    const distance = async () => {
      const [stop, select] = [await stopButton(page).boundingBox(), await selectTrigger(page).boundingBox()]
      return stop && select && Math.abs(stop.y + stop.height / 2 - (select.y + select.height / 2))
    }
    await expect.poll(distance, { timeout: TIMEOUT_MS }).toBeLessThan(1)
  }, 60_000)

  it('shows a refusal, and lets Arrêter be pressed again, when the stop request fails', async () => {
    const page = await open(FIXTURE, '/features/payroll-export')
    await page.route('**/api/stop', (route) => route.abort())
    await stopButton(page).click({ timeout: TIMEOUT_MS })
    await page.getByRole('alert').waitFor({ timeout: TIMEOUT_MS })
    expect(await page.locator('button[data-pending="true"]').count()).toBe(0)
  }, 60_000)

  it('offers Arrêter again, not pending, on the run that resumes one it stopped', async () => {
    const telemetryDir = join(dir, 'runs')
    const telemetry = jsonlTelemetry(telemetryDir)
    const pipeline = readFileSync(join(FIXTURE, LATER, 'events.jsonl'), 'utf8')
      .split('\n')
      .find((line) => line.includes('"run.pipeline"'))
    if (pipeline === undefined) {
      throw new Error(`run ${LATER} has no pipeline line in the fixture`)
    }
    const feature = FeatureName.parse('expense-reports')
    const startLive = (command: 'run' | 'resume', pid: number) => {
      const writer = telemetry.start({ feature, command, pid, startedAt: new Date().toISOString() })
      writer.append({ kind: 'trace' }, pipeline)
      return writer
    }
    startLive('run', 41)
    let driven: DrivenFeature[] = [{ feature, driver: { pid: 41, since: new Date().toISOString() }, inbox: false }]
    const served = await serveViewer({
      telemetry,
      actions: {
        ...REFUSING_ACTIONS,
        driven: async () => driven,
        stop: () => Promise.resolve({ stopped: feature, pid: 41 }),
      },
      dist: DIST,
      docs: join(DIST, 'no-docs'),
      port: await freePort(),
      warn: () => {},
    })
    close = served.close
    browser = await chromium.launch()
    const page = await browser.newPage()
    await page.goto(`${served.url}/features/expense-reports`)
    await stopButton(page).click({ timeout: TIMEOUT_MS })
    await page.locator('button[data-pending="true"]', { hasText: 'Arrêter' }).waitFor({ timeout: TIMEOUT_MS })
    driven = []
    await stopButton(page).waitFor({ state: 'detached', timeout: TIMEOUT_MS })
    startLive('resume', 42)
    driven = [{ feature, driver: { pid: 42, since: new Date().toISOString() }, inbox: false }]
    await stopButton(page).waitFor({ timeout: 30_000 })
    expect(await page.locator('button[data-pending="true"]', { hasText: 'Arrêter' }).count()).toBe(0)
  }, 90_000)

  const GateButtons = ['Approuver', 'Demander des changements', 'Marquer comme fusionnée']
  const GateWait = {
    on: 'human' as const,
    step: 'spec-review',
    accepts: ['gate.approved' as const, 'gate.changesRequested' as const, 'pr.merged' as const],
  }
  const RetryWait = { on: 'retry' as const, step: 'spec', error: 'tests red' }
  const liveWait = (options: { inbox: boolean; waiting?: Waiting; resume?: Actions['resume'] }) =>
    openWith({
      source: FIXTURE,
      path: '/features/payroll-export',
      running: true,
      waits: { feature: options.waiting ?? GateWait },
      actions: {
        driven: async () => [{ ...payrollDriver, inbox: options.inbox }],
        ...(options.resume !== undefined && { resume: options.resume }),
      },
    })
  const isEnabled = (page: Page, name: string) =>
    page.getByRole('button', { name, exact: true }).isEnabled({ timeout: TIMEOUT_MS })

  it('enables the gate’s buttons on a live run when its process takes answers through its inbox, saying the answer goes to it', async () => {
    const page = await liveWait({ inbox: true })
    await page
      .getByText(
        'Un process pilote la feature : les réponses aux gates et les relances lui sont transmises, les autres actions reviennent quand il s’arrête.',
      )
      .first()
      .waitFor({ timeout: TIMEOUT_MS })
    await expect
      .poll(() => Promise.all(GateButtons.map((name) => isEnabled(page, name))), { timeout: TIMEOUT_MS })
      .toEqual([true, true, true])
    expect(
      await page.getByText('Un process pilote la feature : les actions reviennent quand il s’arrête.').count(),
    ).toBe(0)
  }, 60_000)

  it('keeps the gate’s buttons disabled on a live run whose process takes no answer, saying the actions come back when it stops', async () => {
    const page = await liveWait({ inbox: false })
    await page
      .getByText('Un process pilote la feature : les actions reviennent quand il s’arrête.')
      .first()
      .waitFor({ timeout: TIMEOUT_MS })
    await page.waitForLoadState('networkidle')
    expect(await Promise.all(GateButtons.map((name) => isEnabled(page, name)))).toEqual([false, false, false])
  }, 60_000)

  it('sends a retry to the inbox from a live run and opens no launch', async () => {
    const resumes: Resume[] = []
    const page = await liveWait({
      inbox: true,
      waiting: RetryWait,
      resume: ({ feature, ticket, event }) => {
        resumes.push({ ticket, event })
        return Promise.resolve({ answered: feature })
      },
    })
    await page
      .getByText(
        'Un process pilote la feature : les réponses aux gates et les relances lui sont transmises, les autres actions reviennent quand il s’arrête.',
      )
      .first()
      .waitFor({ timeout: TIMEOUT_MS })
    await expect.poll(() => isEnabled(page, 'Relancer'), { timeout: TIMEOUT_MS }).toBe(true)
    await page.getByRole('button', { name: 'Relancer', exact: true }).click()
    await page.getByText('Réponse transmise au process qui pilote payroll-export').waitFor({ timeout: TIMEOUT_MS })
    expect(resumes).toEqual([{ ticket: undefined, event: { type: 'retry' } }])
    expect(new URL(page.url()).pathname).toBe('/features/payroll-export')
  }, 60_000)

  it('sends an approval to the inbox from a live run and opens no launch', async () => {
    const resumes: Resume[] = []
    const page = await liveWait({
      inbox: true,
      resume: ({ feature, ticket, event }) => {
        resumes.push({ ticket, event })
        return Promise.resolve({ answered: feature })
      },
    })
    await expect.poll(() => isEnabled(page, 'Approuver'), { timeout: TIMEOUT_MS }).toBe(true)
    await page.getByRole('button', { name: 'Approuver', exact: true }).click()
    await page.getByText('Réponse transmise au process qui pilote payroll-export').waitFor({ timeout: TIMEOUT_MS })
    expect(resumes).toEqual([{ ticket: undefined, event: { type: 'gate.approved' } }])
    expect(new URL(page.url()).pathname).toBe('/features/payroll-export')
  }, 60_000)

  it('shows the refusal of an answer the inbox does not take, and opens no launch', async () => {
    const page = await liveWait({
      inbox: true,
      resume: () => Promise.resolve({ refused: 'ticket 01 waits on no human', why: 'refused' }),
    })
    await expect.poll(() => isEnabled(page, 'Approuver'), { timeout: TIMEOUT_MS }).toBe(true)
    await page.getByRole('button', { name: 'Approuver', exact: true }).click()
    await page.getByText('ticket 01 waits on no human').waitFor({ timeout: TIMEOUT_MS })
    expect(new URL(page.url()).pathname).toBe('/features/payroll-export')
  }, 60_000)

  it('refetches the run’s snapshots once the inbox takes the answer', async () => {
    const page = await liveWait({ inbox: true, resume: ({ feature }) => Promise.resolve({ answered: feature }) })
    await expect.poll(() => isEnabled(page, 'Approuver'), { timeout: TIMEOUT_MS }).toBe(true)
    const held: string[] = []
    await page.route('**/api/runs/*/snapshots', (route) => {
      held.push(route.request().url())
    })
    await expect.poll(() => held.length, { timeout: TIMEOUT_MS }).toBe(1)
    await page.getByRole('button', { name: 'Approuver', exact: true }).click()
    await page.getByText('Réponse transmise au process qui pilote payroll-export').waitFor({ timeout: TIMEOUT_MS })
    await expect.poll(() => held.length, { timeout: TIMEOUT_MS }).toBe(2)
    expect(held[1]).toBe(held[0])
  }, 60_000)

  it('picks a run from the select keeping the tab, and the latest run to clear the pick', async () => {
    const page = await open(FIXTURE, '/features/expense-reports/machines')
    await selectTrigger(page).waitFor({ timeout: TIMEOUT_MS })
    await selectTrigger(page).click()
    await page.getByRole('option', { name: new RegExp(EARLIER) }).click()
    await page.getByRole('link', { name: `Repris par ${LATER} →` }).waitFor({ timeout: TIMEOUT_MS })
    expect(new URL(page.url()).pathname).toBe('/features/expense-reports/machines')
    expect(new URL(page.url()).search).toBe(`?run=${EARLIER}`)
    await selectTrigger(page).click()
    await page.getByRole('option', { name: /dernier run/ }).click()
    await selectTrigger(page).filter({ hasText: 'dernier run' }).waitFor({ timeout: TIMEOUT_MS })
    expect(new URL(page.url()).pathname).toBe('/features/expense-reports/machines')
    expect(new URL(page.url()).search).toBe('')
  }, 60_000)

  it('moves to a resume that starts, with no reload, when no run is picked', async () => {
    const telemetryDir = join(dir, 'runs')
    mkdirSync(telemetryDir)
    cpSync(join(FIXTURE, EARLIER), join(telemetryDir, EARLIER), { recursive: true })
    const served = await serveViewer({
      telemetry: jsonlTelemetry(telemetryDir),
      actions: REFUSING_ACTIONS,
      dist: DIST,
      docs: join(DIST, 'no-docs'),
      port: await freePort(),
      warn: () => {},
    })
    close = served.close
    browser = await chromium.launch()
    const page = await browser.newPage()
    await page.goto(`${served.url}/features/expense-reports`)
    await selectTrigger(page).filter({ hasText: EARLIER }).waitFor({ timeout: TIMEOUT_MS })
    await page.evaluate(() => Reflect.set(window, 'marker', 'kept'))
    cpSync(join(FIXTURE, LATER), join(telemetryDir, LATER), { recursive: true })
    await selectTrigger(page).filter({ hasText: LATER }).waitFor({ timeout: 30_000 })
    expect(await page.evaluate(() => Reflect.get(window, 'marker'))).toBe('kept')
    expect(new URL(page.url()).search).toBe('')
  }, 90_000)

  it('leads back to the home page and its card with the back arrow', async () => {
    const page = await open(FIXTURE, '/features/expense-reports')
    await page.getByRole('link', { name: '← Fonctionnalités' }).click()
    await page.getByRole('link', { name: 'expense-reports' }).waitFor({ timeout: TIMEOUT_MS })
    expect(new URL(page.url()).pathname).toBe('/')
  }, 60_000)

  it('says Run introuvable at an unknown run’s URL, and links to the feature’s newest run', async () => {
    const page = await open(FIXTURE, '/features/expense-reports?run=nope')
    await page.getByText('Run introuvable').waitFor({ timeout: TIMEOUT_MS })
    expect(new URL(page.url()).search).toBe('?run=nope')
    await page.getByRole('link', { name: new RegExp(LATER) }).click()
    await selectTrigger(page).filter({ hasText: LATER }).waitFor({ timeout: TIMEOUT_MS })
    expect(new URL(page.url()).search).toBe('')
  }, 60_000)

  it('says Run introuvable for a feature without runs, and links to the home page', async () => {
    const page = await open(FIXTURE, '/features/no-such-feature')
    await page.getByText('Run introuvable').waitFor({ timeout: TIMEOUT_MS })
    expect(new URL(page.url()).pathname).toBe('/features/no-such-feature')
    await page.getByRole('link', { name: 'Retour aux fonctionnalités' }).click()
    await page.getByRole('link', { name: 'expense-reports' }).waitFor({ timeout: TIMEOUT_MS })
    expect(new URL(page.url()).pathname).toBe('/')
  }, 60_000)

  it('keeps the picked run and the open attempt across tabs and a closed drawer', async () => {
    const attempt = `${EARLIER}/feature/research-1`
    const page = await open(FIXTURE, `/features/expense-reports?run=${EARLIER}&attempt=${attempt}`)
    await page.getByRole('dialog').waitFor({ timeout: TIMEOUT_MS })
    await page.getByRole('tab', { name: 'Machines', includeHidden: true }).dispatchEvent('click')
    await page.waitForURL(/\/machines/)
    expect(new URL(page.url()).searchParams.get('run')).toBe(EARLIER)
    expect(new URL(page.url()).searchParams.get('attempt')).toBe(attempt)
    await page.keyboard.press('Escape')
    await page.waitForURL((url) => !url.searchParams.has('attempt'))
    expect(new URL(page.url()).pathname).toBe('/features/expense-reports/machines')
    expect(new URL(page.url()).searchParams.get('run')).toBe(EARLIER)
  }, 60_000)

  it('shows the time of each log line in the drawer', async () => {
    const page = await open(FIXTURE, `/features/expense-reports?run=${LATER}&attempt=${LATER}/ticket-01/implement-1`)
    const dialog = page.getByRole('dialog')
    await dialog.getByText('I read the ticket and the plan').waitFor({ timeout: TIMEOUT_MS })
    const times = await dialog.locator('time').allInnerTexts()
    expect(times).toEqual(['09:23:12', '09:23:57', '09:25:28', '09:26:58', '09:28:29', '09:30:00'])
  }, 60_000)

  it('shows a handoff as a card per field, with a table, a list of keys and values, a folded cell and a flag, and its exact JSON behind the toggle', async () => {
    const page = await open(FIXTURE, `/features/expense-reports?run=${LATER}&attempt=${LATER}/ticket-02/implement-1`)
    const dialog = page.getByRole('dialog')
    await dialog.getByRole('tab', { name: 'Handoff' }).click()
    const handoff = dialog.getByRole('region', { name: 'Handoff', exact: true })
    const criteria = handoff.getByRole('table', { name: 'criteria' })
    await criteria.waitFor({ timeout: TIMEOUT_MS })
    expect(await criteria.getByRole('columnheader').allInnerTexts()).toEqual(['criterion', 'tests'])
    const headings = handoff.getByRole('heading', { level: 3 })
    expect(await headings.evaluateAll((all) => all.map((heading) => heading.textContent))).toEqual([
      'criteria2 éléments',
      'findingsFrom',
      'verdicts',
      'checks',
      'pullRequest',
      'sources',
      'reviews1 élément',
      'pages2 éléments',
    ])
    expect(await handoff.getByRole('term').allInnerTexts()).toEqual(['command', 'green', 'issue'])
    expect(await handoff.getByRole('definition').nth(1).innerText()).toContain('oui')

    const tests = 'src/reports/submit.test.ts › notifies the approver'
    expect(await handoff.getByText(tests).isVisible()).toBe(false)
    await criteria.getByRole('button', { name: 'tests, ligne 1 : 2 éléments' }).click()
    await handoff.getByText(tests).waitFor({ timeout: TIMEOUT_MS })

    await dialog.getByText('JSON brut').click()
    const raw = dialog.getByRole('region', { name: 'Handoff en JSON brut' })
    const events = readFileSync(join(FIXTURE, LATER, 'events.jsonl'), 'utf8')
      .split('\n')
      .filter(Boolean)
    const end = events.map((line) => JSON.parse(line)).find((e) => e.type === 'step.end' && e.where === 'ticket-02')
    expect(JSON.parse(await raw.innerText())).toEqual(end.handoff)
  }, 60_000)

  it('opens the input handoff of an attempt on its Handoff tab, keeps the focus in the drawer, and comes back', async () => {
    const page = await open(FIXTURE, `/features/expense-reports?run=${LATER}&attempt=${LATER}/ticket-02/validate-1`)
    const dialog = page.getByRole('dialog')
    const input = dialog.getByRole('navigation', { name: 'Handoff d’entrée' }).getByRole('link')
    await input.waitFor({ timeout: TIMEOUT_MS })
    expect(await input.getAttribute('title')).toBe('implement #1')
    await input.focus()
    await page.keyboard.press('Enter')
    await dialog.getByRole('table', { name: 'criteria' }).waitFor({ timeout: TIMEOUT_MS })
    expect(new URL(page.url()).searchParams.get('attempt')).toBe(`${LATER}/ticket-02/implement-1`)
    expect(new URL(page.url()).searchParams.get('tab')).toBe('handoff')
    expect(await dialog.evaluate((node) => node.contains(node.ownerDocument.activeElement))).toBe(true)

    await page.goBack()
    await input.waitFor({ timeout: TIMEOUT_MS })
    expect(await dialog.getByRole('tab', { name: 'Log' }).getAttribute('aria-selected')).toBe('true')
  }, 60_000)

  it('opens an input handoff at the top of the drawer, from a drawer scrolled down', async () => {
    const page = await open(FIXTURE, `/features/expense-reports?run=${LATER}&attempt=${LATER}/ticket-02/validate-1`)
    await page.setViewportSize({ width: 375, height: 300 })
    const dialog = page.getByRole('dialog')
    const input = dialog.getByRole('link', { name: /Ouvrir le handoff d’entrée/ })
    await input.waitFor({ timeout: TIMEOUT_MS })
    await input.scrollIntoViewIfNeeded()
    const scrolled = () =>
      dialog.evaluate((node) => Math.max(0, ...[...node.querySelectorAll('*')].map((element) => element.scrollTop)))
    expect(await scrolled()).toBeGreaterThan(50)
    await input.click()
    await dialog.getByRole('table', { name: 'criteria' }).waitFor({ timeout: TIMEOUT_MS })
    expect(await scrolled()).toBeLessThan(30)
  }, 60_000)

  it('forgets the tab of the drawer once closed', async () => {
    const page = await open(
      FIXTURE,
      `/features/expense-reports?run=${LATER}&attempt=${LATER}/ticket-02/implement-1&tab=handoff`,
    )
    const dialog = page.getByRole('dialog')
    await dialog.getByRole('table', { name: 'criteria' }).waitFor({ timeout: TIMEOUT_MS })
    await page.keyboard.press('Escape')
    await dialog.waitFor({ state: 'detached', timeout: TIMEOUT_MS })
    expect(new URL(page.url()).searchParams.has('attempt')).toBe(false)
    expect(new URL(page.url()).searchParams.has('tab')).toBe(false)
  }, 60_000)

  it('lists the handoff of each failed attempt that sent the ticket to a step', async () => {
    const source = withEditedEvents('sent-back', (lines) =>
      lines.map((line) => {
        const event = JSON.parse(line)
        if (event.where !== 'ticket-02') {
          return line
        }
        if (event.type === 'step.end' && ['validate', 'code-review'].includes(event.step)) {
          return JSON.stringify({
            ...event,
            outcome: { ...event.outcome, result: 'failed' },
            handoff: { findings: [] },
          })
        }
        if (event.type === 'step.start' && event.step === 'pull-request') {
          const failures = ['validate', 'code-review'].map((step) => ({ step: { id: step, attempt: 1 } }))
          return JSON.stringify({ ...event, request: { ...event.request, failures } })
        }
        return line
      }),
    )
    const page = await open(source, `/features/expense-reports?run=${LATER}&attempt=${LATER}/ticket-02/pull-request-1`)
    const inputs = page.getByRole('dialog').getByRole('navigation', { name: 'Handoffs d’entrée' }).getByRole('link')
    await inputs.first().waitFor({ timeout: TIMEOUT_MS })
    expect(await inputs.evaluateAll((all) => all.map((link) => link.getAttribute('aria-label')))).toEqual([
      'Ouvrir le handoff d’entrée : validate #1, échoué',
      'Ouvrir le handoff d’entrée : code-review #1, échoué',
    ])
  }, 60_000)

  it('shows a URL as a link opening in a new tab in a card, a nested object, a table cell and a list item, and as text in the JSON', async () => {
    const long = `https://github.com/theodo-group/bernard/pull/91/files#diff-${'a'.repeat(64)}`
    const handoff = {
      pullRequest: long,
      sources: { issue: 'https://example.com/issues/91' },
      tickets: [{ id: '01', pr: 'https://example.com/pull/1' }],
      pages: ['https://example.com/docs'],
      script: 'javascript:alert(1)',
    }
    const copy = withEditedEvents('links', (lines) =>
      lines
        .map((line) => JSON.parse(line))
        .map((e) =>
          e.type === 'step.end' && e.where === 'ticket-02' && e.step === 'implement' ? { ...e, handoff } : e,
        )
        .map((e) => JSON.stringify(e)),
    )
    const page = await open(copy, `/features/expense-reports?run=${LATER}&attempt=${LATER}/ticket-02/implement-1`)
    const dialog = page.getByRole('dialog')
    await dialog.getByRole('tab', { name: 'Handoff' }).click()
    const shown = dialog.getByRole('region', { name: 'Handoff', exact: true })
    await shown.getByRole('table', { name: 'tickets' }).waitFor({ timeout: TIMEOUT_MS })
    const links = shown.getByRole('link')
    expect(await links.allInnerTexts()).toEqual([
      long,
      'https://example.com/issues/91',
      'https://example.com/pull/1',
      'https://example.com/docs',
    ])
    expect(
      await links.evaluateAll((all) =>
        all.map((a) => [a.getAttribute('href'), a.getAttribute('target'), a.getAttribute('rel')]),
      ),
    ).toEqual(
      [long, 'https://example.com/issues/91', 'https://example.com/pull/1', 'https://example.com/docs'].map((url) => [
        url,
        '_blank',
        'noopener',
      ]),
    )
    expect(await links.first().evaluate((a) => getComputedStyle(a).wordBreak)).toBe('break-all')
    expect(await shown.getByText('javascript:alert(1)').evaluate((node) => node.tagName)).toBe('SPAN')

    await dialog.getByText('JSON brut').click()
    const raw = dialog.getByRole('region', { name: 'Handoff en JSON brut' })
    expect(JSON.parse(await raw.innerText())).toEqual(handoff)
    expect(await raw.getByRole('link').count()).toBe(0)
  }, 60_000)

  it('shows what a live session waits on and its slow badge on its card and in its drawer, with no last command', async () => {
    const page = await openWith({ source: FIXTURE, path: '/', running: true })
    const card = page.getByRole('link', { name: /implement #1/ })
    await card.getByText(/attend Bash · \d+ min/).waitFor({ timeout: TIMEOUT_MS })
    expect(await card.innerText()).not.toContain('→')
    const badge = card.getByText(/lent · \d+ min \(habituel 5\)/)
    await hoverUntilTooltip(badge, page.getByText(/médiane 5 min 00 · p90 6 min 52 · 7 tentatives réussies/))

    await card.click()
    const dialog = page.getByRole('dialog')
    await dialog.getByText('dernière activité', { exact: true }).waitFor({ timeout: TIMEOUT_MS })
    await dialog.getByText(/attend Bash · \d+ min/).waitFor({ timeout: TIMEOUT_MS })
    await dialog.getByText(/lent · \d+ min \(habituel 5\)/).waitFor({ timeout: TIMEOUT_MS })
  }, 60_000)
  const Deciding = '20261102-160000'
  const card = (page: Page) =>
    page.locator('.card', { has: page.getByRole('heading', { name: 'Décisions', exact: true }) })
  const panel = (page: Page) => page.getByRole('dialog', { name: 'Décisions', exact: true })
  const row = (page: Page, question: string) => panel(page).getByRole('listitem').filter({ hasText: question })
  const openPanel = async (page: Page) => {
    await card(page).getByRole('link', { name: 'Décisions', exact: true }).click({ timeout: TIMEOUT_MS })
    await panel(page).getByRole('listitem').first().waitFor({ timeout: TIMEOUT_MS })
  }

  it('shows the question and the answer of the first three decisions on the card, then … when there are more', async () => {
    const page = await open(FIXTURE, '/features/vat-rates')
    await card(page).getByText('…', { exact: true }).waitFor({ timeout: TIMEOUT_MS })
    const items = await card(page).getByRole('listitem').allInnerTexts()
    expect(items).toHaveLength(4)
    expect(items[2]).toContain('Standard and reduced rates')
    expect(items[3]).toBe('…')
    const text = await card(page).innerText()
    expect(text).not.toContain('Standard rates only')
    expect(text).not.toContain('confirmée')
    expect(text).not.toContain('Gate spec-review')
  }, 60_000)

  it('opens a panel listing every decision of the run by step and attempt from anywhere on the card, and closes it', async () => {
    const page = await open(FIXTURE, '/features/vat-rates')
    await card(page).getByText('…', { exact: true }).waitFor({ timeout: TIMEOUT_MS })
    const box = await card(page).boundingBox()
    await page.mouse.click((box?.x ?? 0) + (box?.width ?? 0) / 2, (box?.y ?? 0) + (box?.height ?? 0) - 8)
    await panel(page).getByRole('heading', { level: 3 }).first().waitFor({ timeout: TIMEOUT_MS })
    expect(new URL(page.url()).searchParams.get('decisions')).toBe('true')
    const sections = await panel(page).getByRole('heading', { level: 3 }).allInnerTexts()
    expect(sections.map((text) => text.split(/\s*\n\s*/))).toEqual([
      ['feature', 'research #1', '1 décision'],
      ['feature', 'spec #1', '2 décisions'],
      ['feature', 'spec-review', '1 décision'],
    ])
    const gate = await row(page, 'Gate spec-review').innerText()
    expect(gate).toContain('approuvée sans humain')
    expect(gate).toContain('approved without a human, per the gate policy')
    await page.keyboard.press('Escape')
    await panel(page).waitFor({ state: 'detached', timeout: TIMEOUT_MS })
    expect(new URL(page.url()).searchParams.has('decisions')).toBe(false)
  }, 60_000)

  it('keeps the page where it was scrolled to while the panel opens and closes', async () => {
    const page = await open(FIXTURE, '/features/vat-rates')
    await page.setViewportSize({ width: 700, height: 500 })
    await card(page).getByText('…', { exact: true }).waitFor({ timeout: TIMEOUT_MS })
    await card(page).scrollIntoViewIfNeeded()
    const scrolled = await page.evaluate('window.scrollY')
    expect(scrolled).toBeGreaterThan(0)
    await openPanel(page)
    await page.keyboard.press('Escape')
    await panel(page).waitFor({ state: 'detached', timeout: TIMEOUT_MS })
    expect(await page.evaluate('window.scrollY')).toBe(scrolled)
  }, 60_000)

  it('shows an attempt over the panel, and the panel again once the attempt is closed', async () => {
    const page = await open(FIXTURE, `/features/vat-rates?decisions=true&attempt=${Deciding}/feature/spec-1`)
    await page.getByRole('dialog').getByText('spec', { exact: true }).waitFor({ timeout: TIMEOUT_MS })
    expect(await panel(page).count()).toBe(0)
    await page.keyboard.press('Escape')
    await panel(page).waitFor({ timeout: TIMEOUT_MS })
  }, 60_000)

  it('opens the attempt that took a decision from its section, and comes back to the panel as it was filtered', async () => {
    const page = await open(FIXTURE, '/features/vat-rates?decisions=true')
    await panel(page).getByRole('button', { name: 'changée 1' }).click({ timeout: TIMEOUT_MS })
    await panel(page).getByRole('link', { name: 'spec #1' }).click({ timeout: TIMEOUT_MS })
    await panel(page).waitFor({ state: 'detached', timeout: TIMEOUT_MS })
    expect(new URL(page.url()).searchParams.get('attempt')).toBe(`${Deciding}/feature/spec-1`)
    await page.keyboard.press('Escape')
    await panel(page).getByText('1 décision sur 4').waitFor({ timeout: TIMEOUT_MS })
    expect(await panel(page).getByRole('heading', { level: 3 }).count()).toBe(1)
    await expect
      .poll(() => page.evaluate('document.activeElement?.textContent'), { timeout: TIMEOUT_MS })
      .toBe('spec #1')
    await page.keyboard.press('Escape')
    await panel(page).waitFor({ state: 'detached', timeout: TIMEOUT_MS })
    await openPanel(page)
    expect(await panel(page).getByRole('button', { name: 'changée 1' }).getAttribute('aria-pressed')).toBe('false')
  }, 60_000)

  it('opens the panel on a step’s decisions from its counter, and widens it to the run’s', async () => {
    const page = await open(FIXTURE, '/features/vat-rates')
    await page.getByRole('link', { name: 'feature · spec : 2 décisions', exact: true }).click({ timeout: TIMEOUT_MS })
    await panel(page).getByText('2 décisions sur 4').waitFor({ timeout: TIMEOUT_MS })
    expect(new URL(page.url()).searchParams.get('decisions')).toBe('feature/spec')
    expect(await panel(page).getByRole('combobox', { name: 'Étape' }).inputValue()).toBe('feature/spec')
    expect(await row(page, 'The EU TEDB database').count()).toBe(0)
    await panel(page).getByRole('button', { name: 'Effacer les filtres' }).click()
    await row(page, 'The EU TEDB database').waitFor({ timeout: TIMEOUT_MS })
    expect(new URL(page.url()).searchParams.get('decisions')).toBe('true')
  }, 60_000)

  it('keeps showing a picked status on a step that took no decision of it', async () => {
    const page = await open(FIXTURE, '/features/vat-rates?decisions=true')
    await panel(page).getByRole('button', { name: 'changée 1' }).click({ timeout: TIMEOUT_MS })
    await panel(page).getByRole('combobox', { name: 'Étape' }).selectOption('feature/research')
    const picked = panel(page).getByRole('button', { name: 'changée 0' })
    await picked.waitFor({ timeout: TIMEOUT_MS })
    expect(await picked.getAttribute('aria-pressed')).toBe('true')
    expect(await panel(page).getByRole('listitem').count()).toBe(0)
    await picked.click()
    await row(page, 'The EU TEDB database').waitFor({ timeout: TIMEOUT_MS })
  }, 60_000)

  it('offers a way back from a step that took no decision', async () => {
    const page = await open(FIXTURE, '/features/vat-rates?decisions=ticket-09/implement')
    const select = panel(page).getByRole('combobox', { name: 'Étape' })
    await select.waitFor({ timeout: TIMEOUT_MS })
    expect(await select.locator('option:checked').innerText()).toBe('09 · implement (0)')
    await panel(page).getByRole('button', { name: 'Effacer les filtres' }).click()
    await row(page, 'The EU TEDB database').waitFor({ timeout: TIMEOUT_MS })
  }, 60_000)

  it('keeps the decisions a text finds, and says when it finds none', async () => {
    const page = await open(FIXTURE, '/features/vat-rates?decisions=true')
    const search = panel(page).getByRole('searchbox', { name: 'Chercher une décision' })
    await search.fill('TEDB', { timeout: TIMEOUT_MS })
    await panel(page).getByText('1 décision sur 4').waitFor({ timeout: TIMEOUT_MS })
    await search.fill('zloty')
    await panel(page)
      .getByRole('status')
      .getByText('Aucune décision pour ces filtres.')
      .waitFor({ timeout: TIMEOUT_MS })
    expect(await panel(page).getByRole('listitem').count()).toBe(0)
  }, 60_000)

  it('lists the decisions an attempt took in its Décisions tab, and none for an attempt that took none', async () => {
    const page = await open(FIXTURE, `/features/vat-rates?attempt=${Deciding}/feature/spec-1`)
    const dialog = page.getByRole('dialog')
    await dialog.getByRole('tab', { name: 'Décisions 2' }).click({ timeout: TIMEOUT_MS })
    await dialog.getByText('How are VAT amounts rounded?').waitFor({ timeout: TIMEOUT_MS })
    expect(await dialog.getByText('Which source for the VAT rates?').count()).toBe(0)
    await dialog.getByRole('tab', { name: '#2, ' }).click()
    const none = dialog.getByRole('tab', { name: 'Décisions 0' })
    await none.waitFor({ timeout: TIMEOUT_MS })
    expect(await none.getAttribute('aria-selected')).toBe('true')
    await dialog.getByText('Aucune décision.').waitFor({ timeout: TIMEOUT_MS })
  }, 60_000)

  it('shows the log alone, with no tab, for a command that took no decision', async () => {
    const copy = withEditedEvents('command', (lines) =>
      lines
        .map((line) => JSON.parse(line))
        .map(({ handoff, ...e }) => {
          if (e.where !== 'ticket-01' || e.step !== 'validate' || e.request === undefined) {
            return { ...e, ...(handoff !== undefined && { handoff }) }
          }
          const { handoff: _handoff, prompt: _prompt, subagents: _subagents, ...request } = e.request
          return { ...e, request: { ...request, run: 'pnpm test' } }
        })
        .map((e) => JSON.stringify(e)),
    )
    const page = await open(copy, `/features/expense-reports?run=${LATER}&attempt=${LATER}/ticket-01/validate-1`)
    const dialog = page.getByRole('dialog')
    await dialog.getByText('environnement', { exact: true }).waitFor({ timeout: TIMEOUT_MS })
    expect(await dialog.getByRole('tab').count()).toBe(0)
  }, 60_000)

  it('marks each decision taken alone, confirmed or changed, with the human’s answer above the agent’s choice', async () => {
    const page = await open(FIXTURE, '/features/vat-rates?decisions=true')
    await row(page, 'The EU TEDB database').waitFor({ timeout: TIMEOUT_MS })
    expect(await row(page, 'The EU TEDB database').innerText()).toContain('prise seule')
    expect(await row(page, 'Half up, per line').innerText()).toContain('confirmée')
    const changed = await row(page, 'Are reduced rates in scope?').innerText()
    expect(changed).toContain('changée')
    expect(changed).toMatch(/Choix de l’agent\s+Standard rates only/)
    expect(changed).toMatch(/Réponse\s+Standard and reduced rates/)
    expect(changed).not.toContain('Autres options')
    expect(await row(page, 'How are VAT amounts rounded?').innerText()).toMatch(
      /Autres options\s+Half even, per invoice/,
    )
  }, 60_000)

  it('offers the decisions of a fixture run waiting on its answers, the panel marking each en attente', async () => {
    const page = await open(FIXTURE, '/features/fuel-cards')
    await page
      .getByRole('link', { name: 'feature · research : 1 décision en attente', exact: true })
      .click({ timeout: TIMEOUT_MS })
    expect(await row(page, 'When are fuel card charges billed?').innerText()).toContain('en attente')
    await page.keyboard.press('Escape')
    await panel(page).waitFor({ state: 'detached', timeout: TIMEOUT_MS })
    await page.getByRole('button', { name: 'Répondre', exact: true }).click({ timeout: TIMEOUT_MS })
    const billing = page.getByRole('dialog').getByRole('radiogroup', { name: 'When are fuel card charges billed?' })
    await billing.waitFor({ timeout: TIMEOUT_MS })
    expect(await billing.getByRole('radio', { name: 'At the end of each month' }).isChecked()).toBe(true)
  }, 60_000)

  it('marks the question of a run recorded with open questions as a question ouverte, with no answer', async () => {
    const page = await open(FIXTURE, `/features/expense-reports?run=${EARLIER}`)
    await openPanel(page)
    const asked = row(page, 'Must every expense carry a receipt?')
    expect(await asked.innerText()).toContain('question ouverte')
    expect(await asked.innerText()).not.toContain('Réponse')
    expect(await card(page).getByText('…', { exact: true }).count()).toBe(0)
    expect(await page.getByText('La trace du run est illisible').count()).toBe(0)
  }, 60_000)

  it('says the run took no decision on a run that took none, with no panel to open', async () => {
    const page = await openWith({ source: FIXTURE, path: '/features/payroll-export', running: true })
    await page.getByText('262-plan').first().waitFor({ timeout: TIMEOUT_MS })
    await page.waitForLoadState('networkidle')
    expect(await card(page).getByText('Aucune décision dans ce run.').count()).toBe(1)
    expect(await card(page).getByRole('link').count()).toBe(0)
  }, 60_000)

  const answering = async () => {
    const copy = copyOfFixture('answering')
    const file = join(copy, Deciding, 'snapshots', 'feature.json')
    const rounding = {
      id: 'rounding',
      question: 'How are VAT amounts rounded?',
      choice: 'Half up, per line',
      why: 'The accounting team rounds each invoice line.',
      options: ['Half even, per invoice'],
    }
    const reduced = {
      id: 'reduced-rates',
      question: 'Are reduced rates in scope?',
      choice: 'Standard rates only',
      why: 'The ticket names the standard rate alone.',
    }
    const waiting = { on: 'answers', step: 'spec', decisions: [rounding, reduced] }
    writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, 'utf8')), value: 'spec', waiting }))
    const { resumes, actions } = recordingResume()
    const page = await openWith({ source: copy, path: '/features/vat-rates', actions })
    await page.getByRole('button', { name: 'Répondre', exact: true }).click({ timeout: TIMEOUT_MS })
    return { dialog: page.getByRole('dialog'), resumes }
  }

  it('shows a waiting step’s decisions with each choice picked, and its other options', async () => {
    const { dialog } = await answering()
    const rounding = dialog.getByRole('radiogroup', { name: 'How are VAT amounts rounded?' })
    await rounding.waitFor({ timeout: TIMEOUT_MS })
    expect(
      await rounding.getByRole('radio').evaluateAll((radios: HTMLInputElement[]) => radios.map((r) => r.value)),
    ).toEqual(['Half up, per line', 'Half even, per invoice', '#autre-réponse'])
    expect(await rounding.getByRole('radio', { name: 'Half up, per line' }).isChecked()).toBe(true)
    expect(await dialog.getByText('The accounting team rounds each invoice line.').count()).toBe(1)
  }, 60_000)

  it('confirms every choice once with Tout confirmer', async () => {
    const { dialog, resumes } = await answering()
    await dialog.getByRole('button', { name: 'Tout confirmer' }).click({ timeout: TIMEOUT_MS })
    await expect
      .poll(() => resumes, { timeout: TIMEOUT_MS })
      .toEqual([{ ticket: undefined, event: { type: 'decisions.confirmed' } }])
  }, 60_000)

  it('sends every answer once one decision is changed to another option', async () => {
    const { dialog, resumes } = await answering()
    await dialog.getByText('Half even, per invoice', { exact: true }).click({ timeout: TIMEOUT_MS })
    await dialog.getByRole('button', { name: 'Envoyer les réponses' }).click()
    await expect
      .poll(() => resumes, { timeout: TIMEOUT_MS })
      .toEqual([
        {
          ticket: undefined,
          event: {
            type: 'decisions.answered',
            answers: { rounding: 'Half even, per invoice', 'reduced-rates': 'Standard rates only' },
          },
        },
      ])
  }, 60_000)

  it('sends a free answer typed under Autre réponse', async () => {
    const { dialog, resumes } = await answering()
    const reduced = dialog.getByRole('radiogroup', { name: 'Are reduced rates in scope?' })
    await reduced.getByText('Autre réponse', { exact: true }).click({ timeout: TIMEOUT_MS })
    const send = dialog.getByRole('button', { name: 'Envoyer les réponses' })
    expect(await send.isDisabled()).toBe(true)
    await dialog
      .getByRole('textbox', { name: 'Autre réponse à Are reduced rates in scope?' })
      .fill('Only the 5.5% rate')
    await send.click()
    await expect
      .poll(() => resumes, { timeout: TIMEOUT_MS })
      .toEqual([
        {
          ticket: undefined,
          event: {
            type: 'decisions.answered',
            answers: { rounding: 'Half up, per line', 'reduced-rates': 'Only the 5.5% rate' },
          },
        },
      ])
  }, 60_000)

  it('keeps the field of a free answer open while it starts with the agent’s choice', async () => {
    const { dialog } = await answering()
    const reduced = dialog.getByRole('radiogroup', { name: 'Are reduced rates in scope?' })
    await reduced.getByText('Autre réponse', { exact: true }).click({ timeout: TIMEOUT_MS })
    const field = dialog.getByRole('textbox', { name: 'Autre réponse à Are reduced rates in scope?' })
    await field.pressSequentially('Standard rates only, plus 5.5%')
    expect(await field.inputValue()).toBe('Standard rates only, plus 5.5%')
    expect(await reduced.getByRole('radio', { name: 'Autre réponse' }).isChecked()).toBe(true)
  }, 60_000)
})
