import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { FeatureName } from '@bernard/contracts/ids'
import type { Waiting } from '@bernard/contracts/record/snapshot'
import { jsonlTelemetry } from '@bernard/telemetry/jsonl'
import type { DrivenFeature } from '@bernard/telemetry/runs/summary'
import { tempFolder } from '@bernard/testing/temp-folder'
import { type Browser, chromium, type Locator, type Page } from 'playwright'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { type FixtureOptions, freePort, REFUSING_ACTIONS, serveFixture } from '#viewer/screenshots/fixture-server.ts'
import { serveViewer } from '#viewer/server/serve.ts'
import type { Actions } from '#viewer/shared/actions.ts'
import { skipsBrowserTests } from '#viewer/test/browser/chromium.ts'
import { recorder } from '#viewer/test/browser/recorder.ts'
import { newPage } from '#viewer/test/helpers.ts'

const repo = join(import.meta.dirname, '..', '..', '..', '..')
const FIXTURE = join(repo, 'fixtures', 'viewer-run')
const DIST = join(repo, 'dist', 'viewer')
const EARLIER = '20261103-141000'
const LATER = '20261104-091500'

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
  const page = await newPage(browser)
  await page.goto(`${served.url}${path}`)
  return page
}

const selectTrigger = (page: Page) => page.getByRole('button', { name: /Run/ })

type Resume = { ticket?: string | undefined; event: unknown }

function recordingResume() {
  const { items: resumes, record, reached } = recorder<Resume>()
  const actions: Partial<Actions> = {
    resume: ({ ticket, event }) => {
      record({ ticket, event })
      return Promise.resolve({ refused: 'refused', why: 'refused' })
    },
  }
  return { resumes, resumed: reached, actions }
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
  await expect
    .poll(
      async () => {
        await page.mouse.move(0, 0)
        const box = await trigger.boundingBox()
        await page.mouse.move((box?.x ?? 0) + 3, (box?.y ?? 0) + 3)
        await page.mouse.move((box?.x ?? 0) + 5, (box?.y ?? 0) + 4)
        await tooltip.waitFor({ timeout: 1_000 })
        return true
      },
      { interval: 200 },
    )
    .toBe(true)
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
    await selectTrigger(page).waitFor()
    await selectTrigger(page).click()
    const options = await page.getByRole('option').allInnerTexts()
    expect(options).toHaveLength(4)
    expect(options[0]).toContain('latest run')
    expect(options[1]).toContain('20261105-100000')
    expect(options[2]).toContain('20261104-091500')
    expect(options[2]).toContain('resume')
    expect(options[3]).toContain(EARLIER)
    expect(options.join(' ')).not.toContain(OTHER_FEATURE_RUN)
  })

  it('names who started each run in the select, and unknown for a run that names no one', async () => {
    const source = withSecondChain()
    const file = join(source, LATER, 'run.json')
    writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, 'utf8')), startedBy: 'Alice' }))
    const page = await open(source, '/features/expense-reports')
    await selectTrigger(page).waitFor()
    await selectTrigger(page).click()
    const options = await page.getByRole('option').allInnerTexts()
    expect(options[2]).toContain(LATER)
    expect(options[2]).toContain('Alice')
    expect(options[3]).toContain(EARLIER)
    expect(options[3]).toContain('unknown')
  })

  it('shows a picked run alone at its own URL, with a banner leading to the feature’s page', async () => {
    const page = await open(FIXTURE, `/features/expense-reports?run=${EARLIER}`)
    const banner = page.getByRole('link', { name: `Resumed by ${LATER} →` })
    await banner.waitFor()
    expect(new URL(page.url()).search).toBe(`?run=${EARLIER}`)
    await page.getByText('Tickets show once the tickets step has passed.').waitFor()
    expect(await page.getByText('Create and list expense reports').count()).toBe(0)
    await banner.click()
    await page.getByText('Create and list expense reports').waitFor()
    const url = new URL(page.url())
    expect(url.pathname).toBe('/features/expense-reports')
    expect(url.search).toBe('')
  })

  const headerStat = (page: Page, label: string) =>
    page.locator('dl > div').filter({ has: page.locator('dt', { hasText: new RegExp(`^${label}$`) }) })

  it('shows the run’s peak of memory in its header, with its method, as a maximum', async () => {
    const page = await open(FIXTURE, '/features/expense-reports')
    const peak = headerStat(page, 'maximum peak memory')
    await expect.poll(() => peak.locator('dd').textContent()).toBe('1.3 GB local · linux · pss-smaps')
  })

  it('words the peak of memory only under its own stat in the header of a measured run, not in its usage', async () => {
    const page = await open(FIXTURE, '/features/expense-reports')
    await headerStat(page, 'maximum peak memory').waitFor()
    expect(await headerStat(page, 'usage').locator('dd').textContent()).not.toContain('peak')
  })

  it('shows no peak of memory in the header of a run recorded before machine usage, and its usage as before', async () => {
    const page = await open(FIXTURE, `/features/expense-reports?run=${EARLIER}`)
    await page.getByText('The run stopped without delivering the feature').waitFor()
    await expect.poll(() => headerStat(page, 'usage').locator('dd').textContent()).toBe('63K tok · $0.86')
    expect(await headerStat(page, 'maximum peak memory').count()).toBe(0)
  })

  it('shows an attempt’s CPU time and peak of memory in its drawer, with the method that measured them', async () => {
    const page = await open(FIXTURE, `/features/expense-reports?attempt=${LATER}/ticket-01/implement-1`)
    const meta = (label: string) =>
      page.locator('span.flex-col').filter({ has: page.locator('span', { hasText: new RegExp(`^${label}$`) }) })
    await expect
      .poll(() => meta('usage').locator('span.tabular-nums').textContent())
      .toBe('82K tok · $1.65 · 1 min 36 CPU · peak 1.2 GB')
    expect(await meta('measured by').locator('span.tabular-nums').textContent()).toBe('local · linux · pss-smaps')
  })

  const retryingTicket = async () => {
    const { resumes, resumed, actions } = recordingResume()
    const page = await openWith({
      source: withRetryingTicket({ retrySteps: ['plan', 'implement'] }),
      path: '/features/expense-reports',
      actions,
    })
    return { page, resumes, resumed }
  }

  it('sends a plain retry when Retry is pressed alone on a ticket that can be retried from steps', async () => {
    const { page, resumes, resumed } = await retryingTicket()
    await page.getByRole('button', { name: 'Retry', exact: true }).click()
    await resumed(1)
    expect(resumes).toEqual([{ ticket: '02', event: { type: 'retry' } }])
  })

  it('sends a retry from the step picked in Retry from…', async () => {
    const { page, resumes, resumed } = await retryingTicket()
    await page.getByRole('button', { name: 'Retry from…' }).click()
    await page.getByRole('menuitem', { name: 'plan' }).click()
    await resumed(1)
    expect(resumes).toEqual([{ ticket: '02', event: { type: 'retry', from: 'plan' } }])
  })

  it('offers no Retry from… on a ticket waiting on a retry with no step to retry from', async () => {
    const page = await openWith({ source: withRetryingTicket({}), path: '/features/expense-reports' })
    await page.getByRole('button', { name: 'Retry', exact: true }).waitFor()
    expect(await page.getByRole('button', { name: 'Retry from…' }).count()).toBe(0)
  })

  it('offers no Retry from… on the feature’s own wait on a retry', async () => {
    const copy = copyOfFixture('feature-retry')
    const file = join(copy, LATER, 'snapshots', 'feature.json')
    const feature = JSON.parse(readFileSync(file, 'utf8'))
    writeFileSync(
      file,
      JSON.stringify({ ...feature, waiting: { on: 'retry', step: 'tickets', reason: 'down', retrySteps: ['plan'] } }),
    )
    const page = await openWith({ source: copy, path: '/features/expense-reports' })
    await page.getByRole('button', { name: 'Retry', exact: true }).waitFor()
    expect(await page.getByRole('button', { name: 'Retry from…' }).count()).toBe(0)
  })

  it('draws a parallel step as one box, its lanes side by side', async () => {
    const page = await open(FIXTURE, '/features/expense-reports')
    const box = page.locator('[data-parallel="checks"]').first()
    await box.waitFor()
    const lanes = await box.locator('[data-lanes="checks"] > div').all()
    expect(lanes).toHaveLength(2)
    const [first, second] = await Promise.all(lanes.map((lane) => lane.boundingBox()))
    expect(Math.abs((first?.y ?? 0) - (second?.y ?? 1))).toBeLessThan(1)
    expect(first && second && first.x + first.width <= second.x).toBe(true)
    expect(await lanes[0]?.innerText()).toContain('validate')
    expect(await lanes[1]?.innerText()).toContain('code-review')
    expect(await page.locator('[data-parallel]').count()).toBe(2)
  })

  const icons = (lane: Locator, step: string) =>
    lane
      .locator('div.font-medium', { has: lane.page().getByText(step, { exact: true }) })
      .locator('[aria-label]')
      .evaluateAll((nodes) => nodes.map((node) => node.getAttribute('aria-label')))

  it('shows the kind of each step as an icon with its tooltip label and description', async () => {
    const page = await open(FIXTURE, `/features/expense-reports?run=${LATER}`)
    const featureLane = page.locator('section.lane').first()
    const ticketLane = page.locator('section.lane').nth(1)
    await ticketLane.getByText('validate', { exact: true }).waitFor()
    expect(await icons(featureLane, 'research')).toEqual(['AI'])
    expect(await icons(featureLane, 'spec')).toEqual(['AI'])
    expect(await icons(featureLane, 'spec-review')).toEqual(['human'])
    expect(await icons(featureLane, 'plan')).toEqual(['human'])
    expect(await icons(featureLane, 'tickets')).toEqual(['AI'])
    expect(await icons(ticketLane, 'validate')).toEqual(['command'])
    expect(await icons(ticketLane, 'human-review')).toEqual(['human'])
    const tooltipOf = (icon: Locator, { label, description }: { label: string; description: string }) =>
      hoverUntilTooltip(
        icon,
        page.getByRole('tooltip').filter({ hasText: description }).getByText(label, { exact: true }),
      )
    await tooltipOf(featureLane.getByLabel('AI').first(), { label: 'AI', description: 'an AI runs the step' })
    await tooltipOf(ticketLane.getByLabel('command').first(), {
      label: 'command',
      description: 'a command or a script, with no AI',
    })
    await tooltipOf(
      featureLane.locator('div.font-medium', { has: page.getByText('plan', { exact: true }) }).getByLabel('human'),
      { label: 'human', description: 'a human approves or leads the step' },
    )
  })

  it('sets a command step’s name in monospace, and no other step’s', async () => {
    const page = await open(FIXTURE, `/features/expense-reports?run=${LATER}`)
    const validate = page.locator('section.lane').nth(1).getByText('validate', { exact: true })
    await validate.waitFor()
    expect(await validate.getAttribute('class')).toContain('font-mono')
    expect(await page.getByText('research', { exact: true }).getAttribute('class')).not.toContain('font-mono')
  })

  it('draws the tickets step once', async () => {
    const page = await open(FIXTURE, `/features/expense-reports?run=${LATER}`)
    const featureLane = page.locator('section.lane').first()
    await featureLane.getByText('tickets', { exact: true }).waitFor()
    expect(await featureLane.getByText('tickets', { exact: true }).count()).toBe(1)
  })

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
    await featureLane.getByText('ready-for-review--describe', { exact: true }).waitFor()
    const text = await featureLane.innerText()
    expect(text.indexOf('tickets')).toBeLessThan(text.indexOf('ready-for-review--describe'))
    expect(text.indexOf('ready-for-review--describe')).toBeLessThan(text.indexOf('ready-for-review--publish'))
    expect(text.indexOf('ready-for-review--publish')).toBeLessThan(text.indexOf('DONE'))
    expect(text).toContain('detours')
    expect(text.indexOf('detours')).toBeLessThan(text.indexOf('ready-for-review--ci-fix'))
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
    expect(await featureLane.getByLabel(/^ready-for-review--publish: attempt #2.*\(2 attempts\)/).count()).toBe(1)
    expect(await featureLane.getByText('DONE', { exact: true }).getAttribute('class')).toContain('text-success')
  })

  it('draws a tickets command step upstream declares once, as a command with its icon and a monospace name', async () => {
    const copy = withEditedEvents('tickets-command', ([first = '', ...rest]) => {
      const start = JSON.parse(first)
      start.pipeline.upstream.steps.tickets = { command: 'pnpm split', onPass: 'DELIVER', onExhausted: 'BLOCK' }
      return [JSON.stringify(start), ...rest]
    })
    const page = await open(copy, `/features/expense-reports?run=${LATER}`)
    const featureLane = page.locator('section.lane').first()
    await featureLane.getByText('tickets', { exact: true }).waitFor()
    expect(await featureLane.getByText('tickets', { exact: true }).count()).toBe(1)
    expect(await icons(featureLane, 'tickets')).toEqual(['command'])
    expect(await featureLane.getByText('tickets', { exact: true }).getAttribute('class')).toContain('font-mono')
  })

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
    await box.waitFor()
    expect(await box.locator('[data-lanes="checks"] > div').count()).toBe(2)
    expect(await page.getByText('detours').count()).toBeGreaterThan(0)
  })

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
    await featureLane.getByText('detours').waitFor()
    const [, , current, ...drawn] = (await featureLane.innerText()).split('\n')
    expect(current).toBe('rework')
    expect(drawn).toEqual([
      'research',
      'spec',
      'spec-review',
      'plan',
      'tickets',
      'detours',
      'rework',
      'downstream, once the tickets are done',
      'ready-for-review--describe',
      'ready-for-review--publish',
      'DONE',
    ])
  })

  it('shows no Resumes card and no banner for a picked run that is its feature’s newest, and keeps its URL', async () => {
    const page = await open(FIXTURE, `/features/expense-reports?run=${LATER}`)
    await selectTrigger(page).filter({ hasText: LATER }).waitFor()
    await page.getByText('Create and list expense reports').waitFor()
    expect(await page.getByText('Resumes').count()).toBe(0)
    expect(await page.getByText(/Resumed by/).count()).toBe(0)
    expect(new URL(page.url()).search).toBe(`?run=${LATER}`)
  })

  it('shows the banner, leading to the newest chain’s head, on the head of an older chain', async () => {
    const page = await open(withSecondChain(), `/features/expense-reports?run=${LATER}`)
    await page.getByRole('link', { name: 'Resumed by 20261105-100000 →' }).waitFor()
    expect(await page.getByRole('button', { name: /Resume/ }).count()).toBe(0)
  })

  it('offers Resume, and no Stop, on the interrupted head of the newest chain with no process driving it', async () => {
    const page = await open(withInterruptedHead(), `/features/expense-reports?run=${INTERRUPTED}`)
    await page.getByText('interrupted').first().waitFor()
    await page.getByRole('button', { name: /Resume/ }).waitFor()
    expect(await page.getByRole('button', { name: 'Stop' }).count()).toBe(0)
  })

  it('offers Resume, and no Stop, on the stalled head of the newest chain with no process driving it', async () => {
    const page = await open(withSecondChain(), `/features/expense-reports?run=${INTERRUPTED}`)
    await page.getByRole('button', { name: /Resume/ }).waitFor()
    expect(await page.getByRole('button', { name: 'Stop' }).count()).toBe(0)
  })

  it('opens the launch page of a refused resume, saying it was refused before starting, with a Back button', async () => {
    const page = await openWith({
      source: withSecondChain(),
      path: `/features/expense-reports?run=${INTERRUPTED}`,
      actions: { resume: () => Promise.resolve({ refused: 'the tracker is unreachable', why: 'refused' }) },
    })
    await page.getByRole('button', { name: /Resume/ }).click()
    await page.getByText('Resume: refused before starting.').waitFor()
    expect(await page.getByText('the tracker is unreachable').count()).toBe(1)
    await page.getByRole('button', { name: 'Back' }).click()
    await page.getByRole('button', { name: /Resume/ }).waitFor()
    expect(new URL(page.url()).pathname).toBe('/features/expense-reports')
  })

  it('shows Stop on a live run its process drives', async () => {
    const page = await openWith({ source: FIXTURE, path: '/features/payroll-export', running: true })
    await page.getByRole('button', { name: 'Stop' }).waitFor()
  })

  const stopButton = (page: Page) => page.getByRole('button', { name: 'Stop' })
  const payrollDriver = {
    feature: 'payroll-export',
    driver: { pid: 2, since: '2026-11-04T10:00:00.000Z' },
    inbox: true,
  }

  it('shows a ticket queued for a workspace slot with its place, apart from a running and a waiting one', async () => {
    const at = '2026-11-04T10:30:00.000Z'
    const ticket = (id: string, title: string) => ({ id, title, dependsOn: [], graph: 'ticket' })
    const state = (actor: string, view: { state: string; step: string } & Record<string, unknown>) => ({
      at,
      type: 'state',
      actor,
      paths: view.step,
      view,
    })
    const page = await openWith({
      source: FIXTURE,
      path: '/features/payroll-export',
      running: true,
      events: [
        {
          at,
          type: 'tickets',
          tickets: [ticket('11', 'Queued ticket'), ticket('12', 'Running ticket'), ticket('13', 'Waiting ticket')],
        },
        {
          at,
          type: 'step.start',
          where: 'ticket-11',
          attemptId: 'ticket-11/implement-1',
          supervisor: 'none',
          step: 'implement',
          ticket: '11',
          attempt: 1,
          request: {
            feature: 'payroll-export',
            branch: 'ticket/payroll-export-11',
            baseBranch: 'feat/payroll-export',
            ticket: '11',
            step: 'implement',
            attempt: 1,
            prompt: { params: {} },
            subagents: [],
            handoff: 'implement',
          },
        },
        state('ticket-11', { state: 'queued', step: 'implement', attempt: 1, crashes: 0, place: 2 }),
        state('ticket-12', { state: 'running', step: 'implement', attempt: 1, crashes: 0 }),
        state('ticket-13', {
          state: 'waiting',
          step: 'human-review',
          on: 'human',
          accepts: ['gate.approved'],
        }),
      ],
    })
    const lane = (title: string) => page.locator('section.lane', { hasText: title })

    await lane('Queued ticket').getByText('implement: waits for a slot, place 2').waitFor()
    await lane('Running ticket').getByText('implement: running').waitFor()
    await lane('Waiting ticket').getByText('human-review: waits for a human').waitFor()
    expect(await lane('Queued ticket').getByText('running').count()).toBe(0)
    expect(
      await lane('Queued ticket')
        .getByText(/^implement: \d/)
        .count(),
    ).toBe(0)
  })

  it('shows no Stop on a live run no process drives', async () => {
    const page = await openWith({
      source: FIXTURE,
      path: '/features/payroll-export',
      actions: { driven: async () => [] },
      running: true,
    })
    await page.getByText('running', { exact: true }).first().waitFor()
    await page.waitForLoadState('networkidle')
    expect(await stopButton(page).count()).toBe(0)
  })

  it('shows no Stop on an interrupted run, though a process drives its feature', async () => {
    const page = await openWith({
      source: withInterruptedHead(),
      path: `/features/expense-reports?run=${INTERRUPTED}`,
      actions: { driven: async () => [{ ...payrollDriver, feature: 'expense-reports' }] },
    })
    await page.getByText('interrupted').first().waitFor()
    await page.waitForLoadState('networkidle')
    expect(await stopButton(page).count()).toBe(0)
  })

  it('shows no Stop on an ended run, though a process drives its feature', async () => {
    const page = await openWith({
      source: FIXTURE,
      path: `/features/expense-reports?run=${EARLIER}`,
      actions: { driven: async () => [{ ...payrollDriver, feature: 'expense-reports' }] },
    })
    await page.getByRole('link', { name: `Resumed by ${LATER} →` }).waitFor()
    await page.waitForLoadState('networkidle')
    expect(await stopButton(page).count()).toBe(0)
  })

  it('shows no Stop when the viewer has no actions', async () => {
    const page = await openWith({ source: FIXTURE, path: '/features/payroll-export', actions: 'none', running: true })
    await selectTrigger(page).waitFor()
    await page.waitForLoadState('networkidle')
    expect(await stopButton(page).count()).toBe(0)
  })

  it('keeps Stop pending once pressed, and posts the stop of its feature', async () => {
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
    await stopButton(page).click()
    await page.locator('button[data-pending="true"]', { hasText: 'Stop' }).waitFor()
    expect(stops).toEqual(['payroll-export'])
  })

  it('shows the refusal of a stop, and lets Stop be pressed again', async () => {
    const page = await openWith({
      source: FIXTURE,
      path: '/features/payroll-export',
      actions: {
        stop: () => Promise.resolve({ refused: 'no process drives feature payroll-export', why: 'idle' }),
      },
    })
    await stopButton(page).click()
    await page.getByRole('alert').getByText('no process drives feature payroll-export').waitFor()
    expect(await page.locator('button[data-pending="true"]').count()).toBe(0)
  })

  it('keeps Stop in line with the run select when its stop is refused', async () => {
    const page = await openWith({
      source: FIXTURE,
      path: '/features/payroll-export',
      actions: {
        stop: () => Promise.resolve({ refused: 'no process drives feature payroll-export', why: 'idle' }),
      },
    })
    await stopButton(page).click()
    await page.getByRole('alert').waitFor()
    const distance = async () => {
      const [stop, select] = [await stopButton(page).boundingBox(), await selectTrigger(page).boundingBox()]
      return stop && select && Math.abs(stop.y + stop.height / 2 - (select.y + select.height / 2))
    }
    await expect.poll(distance).toBeLessThan(1)
  })

  it('shows a refusal, and lets Stop be pressed again, when the stop request fails', async () => {
    const page = await open(FIXTURE, '/features/payroll-export')
    await page.route('**/api/stop', (route) => route.abort())
    await stopButton(page).click()
    await page.getByRole('alert').waitFor()
    expect(await page.locator('button[data-pending="true"]').count()).toBe(0)
  })

  it('offers Stop again, not pending, on the run that resumes one it stopped', async () => {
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
    const page = await newPage(browser)
    await page.goto(`${served.url}/features/expense-reports`)
    await stopButton(page).click()
    await page.locator('button[data-pending="true"]', { hasText: 'Stop' }).waitFor()
    driven = []
    await stopButton(page).waitFor({ state: 'detached' })
    startLive('resume', 42)
    driven = [{ feature, driver: { pid: 42, since: new Date().toISOString() }, inbox: false }]
    await stopButton(page).waitFor()
    expect(await page.locator('button[data-pending="true"]', { hasText: 'Stop' }).count()).toBe(0)
  })

  const GateButtons = ['Approve', 'Request changes', 'Mark as merged']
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
  const isEnabled = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).isEnabled()

  it('enables the gate’s buttons on a live run when its process takes answers through its inbox, saying the answer goes to it', async () => {
    const page = await liveWait({ inbox: true })
    await page
      .getByText(
        'A process drives the feature: gate answers and retries go to it, the other actions come back when it stops.',
      )
      .first()
      .waitFor()
    await expect.poll(() => Promise.all(GateButtons.map((name) => isEnabled(page, name)))).toEqual([true, true, true])
    expect(await page.getByText('A process drives the feature: the actions come back when it stops.').count()).toBe(0)
  })

  it('keeps the gate’s buttons disabled on a live run whose process takes no answer, saying the actions come back when it stops', async () => {
    const page = await liveWait({ inbox: false })
    await page.getByText('A process drives the feature: the actions come back when it stops.').first().waitFor()
    await page.waitForLoadState('networkidle')
    expect(await Promise.all(GateButtons.map((name) => isEnabled(page, name)))).toEqual([false, false, false])
  })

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
        'A process drives the feature: gate answers and retries go to it, the other actions come back when it stops.',
      )
      .first()
      .waitFor()
    await expect.poll(() => isEnabled(page, 'Retry')).toBe(true)
    await page.getByRole('button', { name: 'Retry', exact: true }).click()
    await page.getByText('Answer passed on to the process that drives payroll-export').waitFor()
    expect(resumes).toEqual([{ ticket: undefined, event: { type: 'retry' } }])
    expect(new URL(page.url()).pathname).toBe('/features/payroll-export')
  })

  it('sends an approval to the inbox from a live run and opens no launch', async () => {
    const resumes: Resume[] = []
    const page = await liveWait({
      inbox: true,
      resume: ({ feature, ticket, event }) => {
        resumes.push({ ticket, event })
        return Promise.resolve({ answered: feature })
      },
    })
    await expect.poll(() => isEnabled(page, 'Approve')).toBe(true)
    await page.getByRole('button', { name: 'Approve', exact: true }).click()
    await page.getByText('Answer passed on to the process that drives payroll-export').waitFor()
    expect(resumes).toEqual([{ ticket: undefined, event: { type: 'gate.approved' } }])
    expect(new URL(page.url()).pathname).toBe('/features/payroll-export')
  })

  it('shows the refusal of an answer the inbox does not take, and opens no launch', async () => {
    const page = await liveWait({
      inbox: true,
      resume: () => Promise.resolve({ refused: 'ticket 01 waits on no human', why: 'refused' }),
    })
    await expect.poll(() => isEnabled(page, 'Approve')).toBe(true)
    await page.getByRole('button', { name: 'Approve', exact: true }).click()
    await page.getByText('ticket 01 waits on no human').waitFor()
    expect(new URL(page.url()).pathname).toBe('/features/payroll-export')
  })

  it('offers the documentation in the refusal toast of an answer the inbox does not take, when the CLI names a guide', async () => {
    const page = await liveWait({
      inbox: true,
      resume: () => Promise.resolve({ refused: 'ticket 01 waits on no human', why: 'refused', guide: 'inbox' }),
    })
    await expect.poll(() => isEnabled(page, 'Approve')).toBe(true)
    await page.getByRole('button', { name: 'Approve', exact: true }).click()
    await page.getByText('ticket 01 waits on no human').waitFor()
    expect(await page.getByRole('button', { name: 'Documentation' }).count()).toBe(1)
  })

  it('refetches the run’s snapshots once the inbox takes the answer', async () => {
    const page = await liveWait({ inbox: true, resume: ({ feature }) => Promise.resolve({ answered: feature }) })
    await expect.poll(() => isEnabled(page, 'Approve')).toBe(true)
    const held = recorder<string>()
    await page.route('**/api/runs/*/snapshots', (route) => {
      held.record(route.request().url())
    })
    await held.reached(1)
    await page.getByRole('button', { name: 'Approve', exact: true }).click()
    await page.getByText('Answer passed on to the process that drives payroll-export').waitFor()
    await held.reached(2)
    expect(held.items[1]).toBe(held.items[0])
  })

  it('picks a run from the select keeping the tab, and the latest run to clear the pick', async () => {
    const page = await open(FIXTURE, '/features/expense-reports/machines')
    await selectTrigger(page).waitFor()
    await selectTrigger(page).click()
    await page.getByRole('option', { name: new RegExp(EARLIER) }).click()
    await page.getByRole('link', { name: `Resumed by ${LATER} →` }).waitFor()
    expect(new URL(page.url()).pathname).toBe('/features/expense-reports/machines')
    expect(new URL(page.url()).search).toBe(`?run=${EARLIER}`)
    await selectTrigger(page).click()
    await page.getByRole('option', { name: /latest run/ }).click()
    await selectTrigger(page).filter({ hasText: 'latest run' }).waitFor()
    expect(new URL(page.url()).pathname).toBe('/features/expense-reports/machines')
    expect(new URL(page.url()).search).toBe('')
  })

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
    const page = await newPage(browser)
    await page.goto(`${served.url}/features/expense-reports`)
    await selectTrigger(page).filter({ hasText: EARLIER }).waitFor()
    await page.evaluate(() => Reflect.set(window, 'marker', 'kept'))
    cpSync(join(FIXTURE, LATER), join(telemetryDir, LATER), { recursive: true })
    await selectTrigger(page).filter({ hasText: LATER }).waitFor()
    expect(await page.evaluate(() => Reflect.get(window, 'marker'))).toBe('kept')
    expect(new URL(page.url()).search).toBe('')
  })

  it('leads back to the home page and its card with the back arrow', async () => {
    const page = await open(FIXTURE, '/features/expense-reports')
    await page.getByRole('link', { name: '← Features' }).click()
    await page.getByRole('link', { name: 'expense-reports' }).waitFor()
    expect(new URL(page.url()).pathname).toBe('/')
  })

  it('says Run not found at an unknown run’s URL, and links to the feature’s newest run', async () => {
    const page = await open(FIXTURE, '/features/expense-reports?run=nope')
    await page.getByText('Run not found').waitFor()
    expect(new URL(page.url()).search).toBe('?run=nope')
    await page.getByRole('link', { name: new RegExp(LATER) }).click()
    await selectTrigger(page).filter({ hasText: LATER }).waitFor()
    expect(new URL(page.url()).search).toBe('')
  })

  it('says Run not found for a feature without runs, and links to the home page', async () => {
    const page = await open(FIXTURE, '/features/no-such-feature')
    await page.getByText('Run not found').waitFor()
    expect(new URL(page.url()).pathname).toBe('/features/no-such-feature')
    await page.getByRole('link', { name: 'Back to features' }).click()
    await page.getByRole('link', { name: 'expense-reports' }).waitFor()
    expect(new URL(page.url()).pathname).toBe('/')
  })

  it('keeps the picked run and the open attempt across tabs and a closed drawer', async () => {
    const attempt = `${EARLIER}/feature/research-1`
    const page = await open(FIXTURE, `/features/expense-reports?run=${EARLIER}&attempt=${attempt}`)
    await page.getByRole('dialog').waitFor()
    await page.getByRole('tab', { name: 'Machines', includeHidden: true }).dispatchEvent('click')
    await page.waitForURL(/\/machines/)
    expect(new URL(page.url()).searchParams.get('run')).toBe(EARLIER)
    expect(new URL(page.url()).searchParams.get('attempt')).toBe(attempt)
    // Warning: not Escape: with the CPU throttled 20 times, it was seen landing on the body, between a blur of the drawer and its refocus, and was lost.
    await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click()
    await page.waitForURL((url) => !url.searchParams.has('attempt'))
    expect(new URL(page.url()).pathname).toBe('/features/expense-reports/machines')
    expect(new URL(page.url()).searchParams.get('run')).toBe(EARLIER)
  })

  it('shows the time of each log line in the drawer', async () => {
    const page = await open(FIXTURE, `/features/expense-reports?run=${LATER}&attempt=${LATER}/ticket-01/implement-1`)
    const dialog = page.getByRole('dialog')
    await dialog.getByText('I read the ticket and the plan').waitFor()
    const times = await dialog.locator('time').allInnerTexts()
    expect(times).toEqual(['09:23:12', '09:23:57', '09:25:28', '09:26:58', '09:28:29', '09:30:00'])
  })

  it('shows a handoff as a card per field, with a table, a list of keys and values, a folded cell and a flag, and its exact JSON behind the toggle', async () => {
    const page = await open(FIXTURE, `/features/expense-reports?run=${LATER}&attempt=${LATER}/ticket-02/implement-1`)
    const dialog = page.getByRole('dialog')
    await dialog.getByRole('tab', { name: 'Handoff' }).click()
    const handoff = dialog.getByRole('region', { name: 'Handoff', exact: true })
    const criteria = handoff.getByRole('table', { name: 'criteria' })
    await criteria.waitFor()
    expect(await criteria.getByRole('columnheader').allInnerTexts()).toEqual(['criterion', 'tests'])
    const headings = handoff.getByRole('heading', { level: 3 })
    expect(await headings.evaluateAll((all) => all.map((heading) => heading.textContent))).toEqual([
      'criteria2 items',
      'findingsFrom',
      'verdicts',
      'checks',
      'pullRequest',
      'sources',
      'reviews1 item',
      'pages2 items',
    ])
    expect(await handoff.getByRole('term').allInnerTexts()).toEqual(['command', 'green', 'issue'])
    expect(await handoff.getByRole('definition').nth(1).innerText()).toContain('yes')

    const tests = 'src/reports/submit.test.ts › notifies the approver'
    expect(await handoff.getByText(tests).isVisible()).toBe(false)
    await criteria.getByRole('button', { name: 'tests, row 1: 2 items' }).click()
    await handoff.getByText(tests).waitFor()

    await dialog.getByText('Raw JSON').click()
    const raw = dialog.getByRole('region', { name: 'Handoff as raw JSON' })
    const events = readFileSync(join(FIXTURE, LATER, 'events.jsonl'), 'utf8')
      .split('\n')
      .filter(Boolean)
    const end = events.map((line) => JSON.parse(line)).find((e) => e.type === 'step.end' && e.where === 'ticket-02')
    expect(JSON.parse(await raw.innerText())).toEqual(end.handoff)
  })

  it('opens the input handoff of an attempt on its Handoff tab, keeps the focus in the drawer, and comes back', async () => {
    const page = await open(FIXTURE, `/features/expense-reports?run=${LATER}&attempt=${LATER}/ticket-02/validate-1`)
    const dialog = page.getByRole('dialog')
    const input = dialog.getByRole('navigation', { name: 'Input handoff' }).getByRole('link')
    await input.waitFor()
    expect(await input.getAttribute('title')).toBe('implement #1')
    await input.focus()
    await page.keyboard.press('Enter')
    await dialog.getByRole('table', { name: 'criteria' }).waitFor()
    expect(new URL(page.url()).searchParams.get('attempt')).toBe(`${LATER}/ticket-02/implement-1`)
    expect(new URL(page.url()).searchParams.get('tab')).toBe('handoff')
    expect(await dialog.evaluate((node) => node.contains(node.ownerDocument.activeElement))).toBe(true)

    await page.goBack()
    await input.waitFor()
    expect(await dialog.getByRole('tab', { name: 'Log' }).getAttribute('aria-selected')).toBe('true')
  })

  it('opens an input handoff at the top of the drawer, from a drawer scrolled down', async () => {
    const page = await open(FIXTURE, `/features/expense-reports?run=${LATER}&attempt=${LATER}/ticket-02/validate-1`)
    await page.setViewportSize({ width: 375, height: 300 })
    const dialog = page.getByRole('dialog')
    const input = dialog.getByRole('link', { name: /Open the input handoff/ })
    await input.waitFor()
    await input.scrollIntoViewIfNeeded()
    const scrolled = () =>
      dialog.evaluate((node) => Math.max(0, ...[...node.querySelectorAll('*')].map((element) => element.scrollTop)))
    expect(await scrolled()).toBeGreaterThan(50)
    await input.click()
    await dialog.getByRole('table', { name: 'criteria' }).waitFor()
    expect(await scrolled()).toBeLessThan(30)
  })

  it('forgets the tab of the drawer once closed', async () => {
    const page = await open(
      FIXTURE,
      `/features/expense-reports?run=${LATER}&attempt=${LATER}/ticket-02/implement-1&tab=handoff`,
    )
    const dialog = page.getByRole('dialog')
    await dialog.getByRole('table', { name: 'criteria' }).waitFor()
    await page.keyboard.press('Escape')
    await dialog.waitFor({ state: 'detached' })
    expect(new URL(page.url()).searchParams.has('attempt')).toBe(false)
    expect(new URL(page.url()).searchParams.has('tab')).toBe(false)
  })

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
    const inputs = page.getByRole('dialog').getByRole('navigation', { name: 'Input handoffs' }).getByRole('link')
    await inputs.first().waitFor()
    expect(await inputs.evaluateAll((all) => all.map((link) => link.getAttribute('aria-label')))).toEqual([
      'Open the input handoff: validate #1, failed',
      'Open the input handoff: code-review #1, failed',
    ])
  })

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
    await shown.getByRole('table', { name: 'tickets' }).waitFor()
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

    await dialog.getByText('Raw JSON').click()
    const raw = dialog.getByRole('region', { name: 'Handoff as raw JSON' })
    expect(JSON.parse(await raw.innerText())).toEqual(handoff)
    expect(await raw.getByRole('link').count()).toBe(0)
  })

  it('shows what a live session waits on and its slow badge on its card and in its drawer, with no last command', async () => {
    const page = await openWith({ source: FIXTURE, path: '/', running: true })
    const card = page.getByRole('link', { name: /implement #1/ })
    await card.getByText(/waiting on Bash · \d+ min/).waitFor()
    expect(await card.innerText()).not.toContain('→')
    const badge = card.getByText(/slow · \d+ min \(usual 5\)/)
    await hoverUntilTooltip(badge, page.getByText(/median 5 min 00 · p90 6 min 52 · 7 successful attempts/))

    await card.click()
    const dialog = page.getByRole('dialog')
    await dialog.getByText('last activity', { exact: true }).waitFor()
    await dialog.getByText(/waiting on Bash · \d+ min/).waitFor()
    await dialog.getByText(/slow · \d+ min \(usual 5\)/).waitFor()
  })
  const Deciding = '20261102-160000'
  const card = (page: Page) =>
    page.locator('.card', { has: page.getByRole('heading', { name: 'Decisions', exact: true }) })
  const panel = (page: Page) => page.getByRole('dialog', { name: 'Decisions', exact: true })
  const row = (page: Page, question: string) => panel(page).getByRole('listitem').filter({ hasText: question })
  const openPanel = async (page: Page) => {
    await card(page).getByRole('link', { name: 'Decisions', exact: true }).click()
    await panel(page).getByRole('listitem').first().waitFor()
  }

  it('shows the question and the answer of the first three decisions on the card, then … when there are more', async () => {
    const page = await open(FIXTURE, '/features/vat-rates')
    await card(page).getByText('…', { exact: true }).waitFor()
    const items = await card(page).getByRole('listitem').allInnerTexts()
    expect(items).toHaveLength(4)
    expect(items[2]).toContain('Standard and reduced rates')
    expect(items[3]).toBe('…')
    const text = await card(page).innerText()
    expect(text).not.toContain('Standard rates only')
    expect(text).not.toContain('confirmed')
    expect(text).not.toContain('Gate spec-review')
  })

  it('opens a panel listing every decision of the run by step and attempt from anywhere on the card, and closes it', async () => {
    const page = await open(FIXTURE, '/features/vat-rates')
    await card(page).getByText('…', { exact: true }).waitFor()
    const box = await card(page).boundingBox()
    await page.mouse.click((box?.x ?? 0) + (box?.width ?? 0) / 2, (box?.y ?? 0) + (box?.height ?? 0) - 8)
    await panel(page).getByRole('heading', { level: 3 }).first().waitFor()
    expect(new URL(page.url()).searchParams.get('decisions')).toBe('true')
    const sections = await panel(page).getByRole('heading', { level: 3 }).allInnerTexts()
    expect(sections.map((text) => text.split(/\s*\n\s*/))).toEqual([
      ['feature', 'research #1', '1 decision'],
      ['feature', 'spec #1', '2 decisions'],
      ['feature', 'spec-review', '1 decision'],
    ])
    const gate = await row(page, 'Gate spec-review').innerText()
    expect(await row(page, 'Gate spec-review').getByText('approved without a human', { exact: true }).count()).toBe(1)
    expect(gate).toContain('approved without a human, per the gate policy')
    await page.keyboard.press('Escape')
    await panel(page).waitFor({ state: 'detached' })
    expect(new URL(page.url()).searchParams.has('decisions')).toBe(false)
  })

  it('keeps the page where it was scrolled to while the panel opens and closes', async () => {
    const page = await open(FIXTURE, '/features/vat-rates')
    await page.setViewportSize({ width: 700, height: 500 })
    await card(page).getByText('…', { exact: true }).waitFor()
    await card(page).scrollIntoViewIfNeeded()
    const scrolled = await page.evaluate('window.scrollY')
    expect(scrolled).toBeGreaterThan(0)
    await openPanel(page)
    await page.keyboard.press('Escape')
    await panel(page).waitFor({ state: 'detached' })
    expect(await page.evaluate('window.scrollY')).toBe(scrolled)
  })

  it('shows an attempt over the panel, and the panel again once the attempt is closed', async () => {
    const page = await open(FIXTURE, `/features/vat-rates?decisions=true&attempt=${Deciding}/feature/spec-1`)
    await page.getByRole('dialog').getByText('spec', { exact: true }).waitFor()
    expect(await panel(page).count()).toBe(0)
    await page.keyboard.press('Escape')
    await panel(page).waitFor()
  })

  it('opens the attempt that took a decision from its section, and comes back to the panel as it was filtered', async () => {
    const page = await open(FIXTURE, '/features/vat-rates?decisions=true')
    await panel(page).getByRole('button', { name: 'changed 1' }).click()
    await panel(page).getByRole('link', { name: 'spec #1' }).click()
    await panel(page).waitFor({ state: 'detached' })
    expect(new URL(page.url()).searchParams.get('attempt')).toBe(`${Deciding}/feature/spec-1`)
    await page.keyboard.press('Escape')
    await panel(page).getByText('1 decision of 4').waitFor()
    expect(await panel(page).getByRole('heading', { level: 3 }).count()).toBe(1)
    await expect.poll(() => page.evaluate('document.activeElement?.textContent')).toBe('spec #1')
    await page.keyboard.press('Escape')
    await panel(page).waitFor({ state: 'detached' })
    await openPanel(page)
    expect(await panel(page).getByRole('button', { name: 'changed 1' }).getAttribute('aria-pressed')).toBe('false')
  })

  it('counts how many decisions of a step await an answer while the others are decided, with each status in its tooltip', async () => {
    const copy = copyOfFixture('some-awaiting')
    const events = join(copy, '20261102-160000', 'events.jsonl')
    writeFileSync(events, readFileSync(events, 'utf8').replace('"status":"changed"', '"status":"awaiting"'))
    const page = await open(copy, '/features/vat-rates')
    const counter = page.getByRole('link', { name: 'feature · spec: 2 decisions, 1 awaiting', exact: true })
    const tooltip = page.getByRole('tooltip')
    await hoverUntilTooltip(counter, tooltip)
    expect(await tooltip.innerText()).toContain('awaiting: 1')
  })

  it('tags the attempt a resumed run left open as stopped during the session, on its dot and in the Reason column', async () => {
    const copy = copyOfFixture('left-open')
    const events = join(copy, EARLIER, 'events.jsonl')
    const lines = readFileSync(events, 'utf8').split('\n')
    writeFileSync(events, lines.filter((line) => !line.includes('"type":"step.end"')).join('\n'))
    const page = await open(copy, '/features/expense-reports')
    const tooltip = page.getByRole('tooltip')
    await hoverUntilTooltip(page.getByLabel(/^research #1,/).first(), tooltip)
    expect(await tooltip.innerText()).toContain('the run stopped during the session')
    await page.goto(`${new URL(page.url()).origin}/features/expense-reports/attempts`)
    const research = page.getByRole('row').filter({ hasText: 'research' })
    await research.getByText('the run stopped during the session').waitFor()
  })

  it('gives the failures that sent an attempt as its reason on the attempts page', async () => {
    const page = await open(FIXTURE, '/features/fuel-cards/attempts')
    await page
      .getByRole('row')
      .filter({ hasText: 'research' })
      .getByText('sent by spec-review (review-major-findings)')
      .waitFor()
  })

  it('opens the panel on a step’s decisions from its counter, and widens it to the run’s', async () => {
    const page = await open(FIXTURE, '/features/vat-rates')
    await page.getByRole('link', { name: 'feature · spec: 2 decisions', exact: true }).click()
    await panel(page).getByText('2 decisions of 4').waitFor()
    expect(new URL(page.url()).searchParams.get('decisions')).toBe('feature/spec')
    expect(await panel(page).getByRole('combobox', { name: 'Step' }).inputValue()).toBe('feature/spec')
    expect(await row(page, 'The EU TEDB database').count()).toBe(0)
    await panel(page).getByRole('button', { name: 'Clear filters' }).click()
    await row(page, 'The EU TEDB database').waitFor()
    expect(new URL(page.url()).searchParams.get('decisions')).toBe('true')
  })

  it('keeps showing a picked status on a step that took no decision of it', async () => {
    const page = await open(FIXTURE, '/features/vat-rates?decisions=true')
    await panel(page).getByRole('button', { name: 'changed 1' }).click()
    await panel(page).getByRole('combobox', { name: 'Step' }).selectOption('feature/research')
    const picked = panel(page).getByRole('button', { name: 'changed 0' })
    await picked.waitFor()
    expect(await picked.getAttribute('aria-pressed')).toBe('true')
    expect(await panel(page).getByRole('listitem').count()).toBe(0)
    await picked.click()
    await row(page, 'The EU TEDB database').waitFor()
  })

  it('offers a way back from a step that took no decision', async () => {
    const page = await open(FIXTURE, '/features/vat-rates?decisions=ticket-09/implement')
    const select = panel(page).getByRole('combobox', { name: 'Step' })
    await select.waitFor()
    expect(await select.locator('option:checked').innerText()).toBe('09 · implement (0)')
    await panel(page).getByRole('button', { name: 'Clear filters' }).click()
    await row(page, 'The EU TEDB database').waitFor()
  })

  it('keeps the decisions a text finds, and says when it finds none', async () => {
    const page = await open(FIXTURE, '/features/vat-rates?decisions=true')
    const search = panel(page).getByRole('searchbox', { name: 'Search a decision' })
    await search.fill('TEDB')
    await panel(page).getByText('1 decision of 4').waitFor()
    await search.fill('zloty')
    await panel(page).getByRole('status').getByText('No decision matches these filters.').waitFor()
    expect(await panel(page).getByRole('listitem').count()).toBe(0)
  })

  it('lists the decisions an attempt took in its Decisions tab, and none for an attempt that took none', async () => {
    const page = await open(FIXTURE, `/features/vat-rates?attempt=${Deciding}/feature/spec-1`)
    const dialog = page.getByRole('dialog')
    await dialog.getByRole('tab', { name: 'Decisions 2' }).click()
    await dialog.getByText('How are VAT amounts rounded?').waitFor()
    expect(await dialog.getByText('Which source for the VAT rates?').count()).toBe(0)
    await dialog.getByRole('tab', { name: '#2, ' }).click()
    const none = dialog.getByRole('tab', { name: 'Decisions 0' })
    await none.waitFor()
    expect(await none.getAttribute('aria-selected')).toBe('true')
    await dialog.getByText('No decision.').waitFor()
  })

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
    await dialog.getByText('environment', { exact: true }).waitFor()
    expect(await dialog.getByRole('tab').count()).toBe(0)
  })

  it('marks each decision taken alone, confirmed or changed, with the human’s answer above the agent’s choice', async () => {
    const page = await open(FIXTURE, '/features/vat-rates?decisions=true')
    await row(page, 'The EU TEDB database').waitFor()
    expect(await row(page, 'The EU TEDB database').innerText()).toContain('taken alone')
    expect(await row(page, 'Half up, per line').innerText()).toContain('confirmed')
    const changed = await row(page, 'Are reduced rates in scope?').innerText()
    expect(changed).toContain('changed')
    expect(changed).toMatch(/Agent’s choice\s+Standard rates only/)
    expect(changed).toMatch(/Answer\s+Standard and reduced rates/)
    expect(changed).not.toContain('Other options')
    expect(await row(page, 'How are VAT amounts rounded?').innerText()).toMatch(
      /Other options\s+Half even, per invoice/,
    )
  })

  it('offers the decisions of a fixture run waiting on its answers, the panel marking each awaiting', async () => {
    const page = await open(FIXTURE, '/features/fuel-cards')
    await page.getByRole('link', { name: 'feature · research: 1 decision awaiting', exact: true }).click()
    expect(await row(page, 'When are fuel card charges billed?').innerText()).toContain('awaiting')
    await page.keyboard.press('Escape')
    await panel(page).waitFor({ state: 'detached' })
    await page.getByRole('button', { name: 'Answer', exact: true }).click()
    const billing = page.getByRole('dialog').getByRole('radiogroup', { name: 'When are fuel card charges billed?' })
    await billing.waitFor()
    expect(await billing.getByRole('radio', { name: 'At the end of each month' }).isChecked()).toBe(true)
  })

  it('marks the question of a run recorded with open questions as an open question, with no answer', async () => {
    const page = await open(FIXTURE, `/features/expense-reports?run=${EARLIER}`)
    await openPanel(page)
    const asked = row(page, 'Must every expense carry a receipt?')
    expect(await asked.innerText()).toContain('open question')
    expect(await asked.innerText()).not.toContain('Answer')
    expect(await card(page).getByText('…', { exact: true }).count()).toBe(0)
    expect(await page.getByText('The run’s trace is unreadable').count()).toBe(0)
  })

  it('says the run took no decision on a run that took none, with no panel to open', async () => {
    const page = await openWith({ source: FIXTURE, path: '/features/payroll-export', running: true })
    await page.getByText('262-plan').first().waitFor()
    await page.waitForLoadState('networkidle')
    expect(await card(page).getByText('No decision in this run.').count()).toBe(1)
    expect(await card(page).getByRole('link').count()).toBe(0)
  })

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
    const { resumes, resumed, actions } = recordingResume()
    const page = await openWith({ source: copy, path: '/features/vat-rates', actions })
    await page.getByRole('button', { name: 'Answer', exact: true }).click()
    return { dialog: page.getByRole('dialog'), resumes, resumed }
  }

  it('shows a waiting step’s decisions with each choice picked, and its other options', async () => {
    const { dialog } = await answering()
    const rounding = dialog.getByRole('radiogroup', { name: 'How are VAT amounts rounded?' })
    await rounding.waitFor()
    expect(
      await rounding.getByRole('radio').evaluateAll((radios: HTMLInputElement[]) => radios.map((r) => r.value)),
    ).toEqual(['Half up, per line', 'Half even, per invoice', '#other-answer'])
    expect(await rounding.getByRole('radio', { name: 'Half up, per line' }).isChecked()).toBe(true)
    expect(await dialog.getByText('The accounting team rounds each invoice line.').count()).toBe(1)
  })

  it('confirms every choice once with Confirm all', async () => {
    const { dialog, resumes, resumed } = await answering()
    await dialog.getByRole('button', { name: 'Confirm all' }).click()
    await resumed(1)
    expect(resumes).toEqual([{ ticket: undefined, event: { type: 'decisions.confirmed' } }])
  })

  it('sends every answer once one decision is changed to another option', async () => {
    const { dialog, resumes, resumed } = await answering()
    await dialog.getByText('Half even, per invoice', { exact: true }).click()
    await dialog.getByRole('button', { name: 'Send the answers' }).click()
    await resumed(1)
    expect(resumes).toEqual([
      {
        ticket: undefined,
        event: {
          type: 'decisions.answered',
          answers: { rounding: 'Half even, per invoice', 'reduced-rates': 'Standard rates only' },
        },
      },
    ])
  })

  it('sends a free answer typed under Other answer', async () => {
    const { dialog, resumes, resumed } = await answering()
    const reduced = dialog.getByRole('radiogroup', { name: 'Are reduced rates in scope?' })
    await reduced.getByText('Other answer', { exact: true }).click()
    const send = dialog.getByRole('button', { name: 'Send the answers' })
    expect(await send.isDisabled()).toBe(true)
    await dialog
      .getByRole('textbox', { name: 'Other answer to Are reduced rates in scope?' })
      .fill('Only the 5.5% rate')
    await send.click()
    await resumed(1)
    expect(resumes).toEqual([
      {
        ticket: undefined,
        event: {
          type: 'decisions.answered',
          answers: { rounding: 'Half up, per line', 'reduced-rates': 'Only the 5.5% rate' },
        },
      },
    ])
  })

  it('keeps the field of a free answer open while it starts with the agent’s choice', async () => {
    const { dialog } = await answering()
    const reduced = dialog.getByRole('radiogroup', { name: 'Are reduced rates in scope?' })
    await reduced.getByText('Other answer', { exact: true }).click()
    const field = dialog.getByRole('textbox', { name: 'Other answer to Are reduced rates in scope?' })
    await field.pressSequentially('Standard rates only, plus 5.5%')
    expect(await field.inputValue()).toBe('Standard rates only, plus 5.5%')
    expect(await reduced.getByRole('radio', { name: 'Other answer' }).isChecked()).toBe(true)
  })
})
