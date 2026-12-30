import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { BranchName, HandoffName, type TicketId, TicketId as TicketIds } from '@bernard/contracts/ids'
import type { StepRequest } from '@bernard/orchestrator/step/step'
import { id } from '@bernard/testing/ids'
import { describe, expect, it } from 'vitest'
import { CoderWorkspaceSlots } from '#cli/adapters/coder/workspace/slots.ts'
import type { RunnerEvent } from '#cli/runners/runner.ts'
import { progressLine } from '#cli/session/progress.ts'
import { fake } from '#cli-test/helpers/fakes/coder-checkout.ts'

const SECOND = TicketIds.parse('02')
const THIRD = TicketIds.parse('03')

function stepOf(ticket: TicketId, { attempt = 1 }: { attempt?: number } = {}): StepRequest {
  return {
    feature: id.FEATURE,
    ticket,
    step: id.defaultStep('implement'),
    prompt: { params: {} },
    subagents: [],
    handoff: HandoffName.parse('implement'),
    maxSilence: 3_600_000,
    attempt,
    branch: BranchName.parse(`ticket/${id.FEATURE}-${ticket}`),
    baseBranch: id.MAIN_BRANCH,
  }
}

function featureStep(): StepRequest {
  return {
    feature: id.FEATURE,
    step: id.defaultStep('plan'),
    prompt: { params: {} },
    subagents: [],
    handoff: HandoffName.parse('plan'),
    maxSilence: 3_600_000,
    attempt: 1,
    branch: BranchName.parse(`feat/${id.FEATURE}`),
    baseBranch: id.MAIN_BRANCH,
  }
}

async function hosting(limit: number) {
  const coder = fake()
  await coder.runner({ maxWorkspaces: limit }).run(featureStep())
  const events: RunnerEvent[] = []
  const runnerOf = () => coder.runner({ maxWorkspaces: limit, onEvent: (event) => events.push(event) })
  const queued = (name: string) =>
    events.flatMap((event) =>
      event.type === 'environment' && event.action === 'queue' && event.where === name
        ? [progressLine(event, false)]
        : [],
    )
  const started = () =>
    existsSync(join(coder.root, 'started')) ? readFileSync(join(coder.root, 'started'), 'utf8') : ''
  return { ...coder, events, runner: runnerOf(), runnerOf, queued, started }
}

describe.concurrent('the workspace slots on Coder', () => {
  it('count the running, starting and pending workspaces of the template, and not the stopped ones nor another template’s', async () => {
    const { root, env } = fake()
    for (const name of [
      'invoices-plan',
      'invoices-01',
      'invoices-02',
      'invoices-03',
      'invoices-04',
      'other-plan',
      'other-04',
    ]) {
      mkdirSync(join(root, 'ws', name), { recursive: true })
    }
    writeFileSync(join(root, 'status.invoices-01'), 'starting')
    writeFileSync(join(root, 'stopped.invoices-02'), '')
    writeFileSync(join(root, 'status.invoices-03'), 'failed')
    writeFileSync(join(root, 'status.invoices-04'), 'pending')
    writeFileSync(join(root, 'template.other-plan'), 'elsewhere')
    writeFileSync(join(root, 'template.other-04'), 'elsewhere')

    expect(await new CoderWorkspaceSlots({ env, template: 'any' }, { limit: 6 }).held()).toEqual({
      features: 1,
      total: 3,
    })
  })

  it('queue a ticket while its workspace would go over the limit, and start it once a parked ticket frees its slot', async ({
    expect,
  }) => {
    const { runner, events, queued, started } = await hosting(2)
    await runner.run(stepOf(id.FIRST_TICKET))

    const second = runner.run(stepOf(SECOND))
    await expect.poll(() => queued('invoices-02')).toEqual(['invoices-02 is queued for a workspace slot: place 1 of 1'])
    const third = runner.run(stepOf(THIRD))
    await expect.poll(() => queued('invoices-03')).toEqual(['invoices-03 is queued for a workspace slot: place 2 of 2'])
    const startsWhileQueued = events.filter((event) => event.type === 'step.start' && event.request.ticket === SECOND)
    await runner.park(id.FEATURE, id.FIRST_TICKET)
    const ran = await second
    await runner.release({ feature: id.FEATURE, ticket: SECOND })
    await third

    expect(startsWhileQueued).toEqual([])
    expect(ran.outcome).toEqual({ result: 'passed', decisions: [] })
    expect(events.filter((event) => event.type === 'step.end' && event.error !== undefined)).toEqual([])
    expect(events).toContainEqual(
      expect.objectContaining({ type: 'step.start', request: expect.objectContaining({ ticket: SECOND, attempt: 1 }) }),
    )
    expect(started()).toBe('')
  })

  it('queue a parked ticket again once it is answered, and start its workspace once a slot frees', async ({
    expect,
  }) => {
    const { runner, queued, started } = await hosting(2)
    await runner.run(stepOf(id.FIRST_TICKET))
    await runner.park(id.FEATURE, id.FIRST_TICKET)
    await runner.run(stepOf(SECOND))

    const answered = runner.run(stepOf(id.FIRST_TICKET, { attempt: 2 }))
    await expect.poll(() => queued('invoices-01')).toEqual(['invoices-01 is queued for a workspace slot: place 1 of 1'])
    const startedWhileQueued = started()
    await runner.release({ feature: id.FEATURE, ticket: SECOND })
    await answered

    expect(startedWhileQueued).toBe('')
    expect(started()).toBe('invoices-01\n')
  })

  it('take no slot for a ticket whose workspace already runs, even at the limit', async () => {
    const { runner, runnerOf, queued } = await hosting(2)
    await runner.run(stepOf(id.FIRST_TICKET))

    const ran = await runnerOf().run(stepOf(id.FIRST_TICKET, { attempt: 2 }))

    expect(ran.outcome.result).toBe('passed')
    expect(queued('invoices-01')).toEqual([])
  })

  it('take no slot for the feature’s workspace that hosts the run, even at the limit', async () => {
    const { runner, runnerOf, queued } = await hosting(2)
    await runner.run(stepOf(id.FIRST_TICKET))

    const ran = await runnerOf().run(featureStep())

    expect(ran.outcome.result).toBe('passed')
    expect(queued('invoices-plan')).toEqual([])
  })

  it('count a workspace once when this process took its slot and `coder list` shows it too', async () => {
    const { runner, queued } = await hosting(3)
    await runner.run(stepOf(id.FIRST_TICKET))

    const ran = await runner.run(stepOf(SECOND))

    expect(ran.outcome.result).toBe('passed')
    expect(queued('invoices-02')).toEqual([])
  })

  it('give a slot back when its workspace fails to be created, and start the next ticket', async () => {
    const { runner, root, queued } = await hosting(2)
    writeFileSync(join(root, 'fail.invoices-01'), '')

    const failed = await runner.run(stepOf(id.FIRST_TICKET)).then(
      () => 'passed',
      () => 'failed',
    )
    const ran = await runner.run(stepOf(SECOND))

    expect(failed).toBe('failed')
    expect(queued('invoices-02')).toEqual([])
    expect(ran.outcome).toEqual({ result: 'passed', decisions: [] })
  })

  it('start no queued ticket once the run is stopped, even when a slot frees', async ({ expect }) => {
    const { runner, runnerOf, root, queued } = await hosting(2)
    await runner.run(stepOf(id.FIRST_TICKET))
    let settled = false
    void runner.run(stepOf(SECOND)).finally(() => {
      settled = true
    })
    await expect.poll(() => queued('invoices-02')).toHaveLength(1)

    await runner.stopAttached()
    await runner.park(id.FEATURE, id.FIRST_TICKET)
    await runnerOf().run(featureStep())

    expect(existsSync(join(root, 'ws', 'invoices-02'))).toBe(false)
    expect(settled).toBe(false)
  })
})

describe.concurrent('the slot of a feature launched on Coder', () => {
  const launchedUnder = ({ running, stopped = [] }: { running: string[]; stopped?: string[] }) => {
    const { root, env } = fake()
    for (const name of running) {
      mkdirSync(join(root, 'ws', name), { recursive: true })
    }
    for (const name of stopped) {
      writeFileSync(join(root, `stopped.${name}`), '')
    }
    return new CoderWorkspaceSlots({ env, template: 'any' }, { limit: 2 }).ofFeature(id.FEATURE)
  }

  it('holds a slot already for a feature whose workspace runs', async () => {
    expect(await launchedUnder({ running: ['orders-plan', 'invoices-plan'] }).holding()).toBe(true)
  })

  it('holds no slot for a feature whose workspace is stopped', async () => {
    expect(
      await launchedUnder({ running: ['orders-plan', 'invoices-plan'], stopped: ['invoices-plan'] }).holding(),
    ).toBe(false)
  })

  it('holds no slot for a feature with no workspace', async () => {
    expect(await launchedUnder({ running: ['orders-plan'] }).holding()).toBe(false)
  })

  it('counts the running workspaces, and those of features, against the limit of 2', async () => {
    const slot = launchedUnder({ running: ['orders-plan', 'orders-01'] })

    expect(slot.limit).toBe(2)
    expect(await slot.held()).toEqual({ features: 1, total: 2 })
  })
})
