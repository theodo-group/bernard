import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { SupervisorKind } from '@bernard/contracts/config'
import { TicketId } from '@bernard/contracts/ids'
import type { HarnessDriver } from '@bernard/orchestrator/ports'
import { id } from '@bernard/testing/ids'
import { describe, expect, it } from 'vitest'
import { LocalWorkspaceSlots } from '#cli/adapters/local/workspace-slots.ts'
import { FeatureHeldError } from '#cli/processes/lock.ts'
import { progressLine } from '#cli/session/progress.ts'
import { LONGER_THAN_A_TEST_MS } from '#cli-test/helpers/machine/processes.ts'
import { driver, featureStep, localRunner, project, step } from '#cli-test/helpers/projects/local-project.ts'

const SECOND = TicketId.parse('02')
const THIRD = TicketId.parse('03')
const SCRATCH = 'tmp/factory'

const clean: HarnessDriver = {
  ...driver,
  command: () => ['sh', '-c', `echo '{"outcome":{"result":"passed","decisions":[]},"handoff":{}}'`],
}

const claim = (root: string, file: string) => join(root, SCRATCH, 'slots', file)

const writeClaim = (root: string, { file, pid }: { file: string; pid: number }) => {
  mkdirSync(join(root, SCRATCH, 'slots'), { recursive: true })
  writeFileSync(claim(root, file), JSON.stringify({ pid, since: new Date().toISOString() }))
}

const deadPid = () => spawnSync('true').pid

async function limitedUnder(root: string, { limit, supervisor }: { limit: number; supervisor: SupervisorKind }) {
  const { ready, events } = localRunner(root, { session: clean, maxWorkspaces: limit, supervisor })
  const runner = await ready
  const queued = (name: string) =>
    events.flatMap((event) =>
      event.type === 'environment' && event.action === 'queue' && event.where === name
        ? [progressLine(event, false)]
        : [],
    )
  return { runner, events, queued }
}

const limited = (root: string, limit: number) => limitedUnder(root, { limit, supervisor: 'none' })

describe.concurrent('the workspace slots on this machine', () => {
  it('count the claims of live processes, and not a dead one’s', async () => {
    const root = project()
    writeClaim(root, { file: 'feature.invoices.lock', pid: process.pid })
    writeClaim(root, { file: 'ticket.invoices-01.lock', pid: process.pid })
    writeClaim(root, { file: 'ticket.invoices-02.lock', pid: deadPid() })

    expect(await new LocalWorkspaceSlots({ root, scratch: SCRATCH }, { limit: 6 }).held()).toEqual({
      features: 1,
      total: 2,
    })
  })

  it('count none with no claim yet', async () => {
    expect(await new LocalWorkspaceSlots({ root: project(), scratch: SCRATCH }, { limit: 6 }).held()).toEqual({
      features: 0,
      total: 0,
    })
  })

  it('give a feature’s claim, which its launch took, to the run session it started, and not to another process', async () => {
    const root = project()
    writeClaim(root, { file: 'feature.invoices.lock', pid: process.ppid })
    const claimed = { kind: 'feature', name: 'invoices' } as const

    await new LocalWorkspaceSlots({ root, scratch: SCRATCH }, { limit: 6, launchedBy: process.pid + 1 })
      .keep(claimed)
      .catch(() => undefined)
    const refused = JSON.parse(readFileSync(claim(root, 'feature.invoices.lock'), 'utf8')).pid
    await new LocalWorkspaceSlots({ root, scratch: SCRATCH }, { limit: 6, launchedBy: process.ppid }).keep(claimed)

    expect(refused).toBe(process.ppid)
    expect(JSON.parse(readFileSync(claim(root, 'feature.invoices.lock'), 'utf8')).pid).toBe(process.pid)
  })

  it('queue a ticket at the limit, unfailed, and start it once a parked ticket frees its claim', async ({ expect }) => {
    const root = project()
    const { runner, events, queued } = await limited(root, 2)
    await runner.run(featureStep())
    await runner.run(step())
    const claimedByTheFirst = existsSync(claim(root, 'ticket.invoices-01.lock'))

    const second = runner.run(step({ ticket: SECOND }))
    await expect.poll(() => queued('invoices-02')).toEqual(['invoices-02 is queued for a workspace slot: place 1 of 1'])
    const third = runner.run(step({ ticket: THIRD }))
    await expect.poll(() => queued('invoices-03')).toEqual(['invoices-03 is queued for a workspace slot: place 2 of 2'])
    const startsWhileQueued = events.filter((event) => event.type === 'step.start' && event.request.ticket === SECOND)
    await runner.park(id.FEATURE, id.FIRST_TICKET)
    const ran = await second
    const claims = [
      existsSync(claim(root, 'ticket.invoices-01.lock')),
      existsSync(claim(root, 'feature.invoices.lock')),
    ]
    await runner.release({ feature: id.FEATURE, ticket: SECOND })
    await third

    expect(claimedByTheFirst).toBe(true)
    expect(claims).toEqual([false, true])
    expect(startsWhileQueued).toEqual([])
    expect(ran.outcome).toEqual({ result: 'passed', decisions: [] })
    expect(events.filter((event) => event.type === 'step.end' && event.error !== undefined)).toEqual([])
    expect(events).toContainEqual(
      expect.objectContaining({ type: 'step.start', request: expect.objectContaining({ ticket: SECOND, attempt: 1 }) }),
    )
  })

  it('queue a parked ticket again once answered, and start it once a released ticket frees its claim', async ({
    expect,
  }) => {
    const root = project()
    const { runner, queued } = await limited(root, 2)
    await runner.run(featureStep())
    await runner.run(step())
    await runner.park(id.FEATURE, id.FIRST_TICKET)
    await runner.run(step({ ticket: SECOND }))

    const answered = runner.run(step({ attempt: 2 }))
    await expect.poll(() => queued('invoices-01')).toEqual(['invoices-01 is queued for a workspace slot: place 1 of 1'])
    await runner.release({ feature: id.FEATURE, ticket: SECOND })
    await answered

    expect(existsSync(claim(root, 'ticket.invoices-02.lock'))).toBe(false)
    expect(existsSync(claim(root, 'ticket.invoices-01.lock'))).toBe(true)
  })

  it('let a second runner of the same process step in the worktree whose claim the first took, at the limit', async () => {
    const root = project()
    const first = await limited(root, 2)
    await first.runner.run(featureStep())
    await first.runner.run(step())
    const second = await limited(root, 2)

    const ran = await second.runner.run(step({ attempt: 2 }))

    expect(ran.outcome.result).toBe('passed')
    expect(second.queued('invoices-01')).toEqual([])
  })

  it('start a queued ticket once the process that held a claim dies', async ({ expect, onTestFinished }) => {
    const root = project()
    const holder = spawn('sleep', [String(LONGER_THAN_A_TEST_MS / 1_000)], { stdio: 'ignore' })
    onTestFinished(() => {
      holder.kill('SIGKILL')
    })
    const exited = new Promise((resolve) => holder.once('exit', resolve))
    writeClaim(root, { file: 'feature.orders.lock', pid: process.pid })
    writeClaim(root, { file: 'ticket.orders-01.lock', pid: holder.pid ?? 0 })
    const { runner, queued } = await limited(root, 2)

    const waiting = runner.run(step())
    await expect.poll(() => queued('invoices-01')).toEqual(['invoices-01 is queued for a workspace slot: place 1 of 1'])
    holder.kill()
    await exited
    const ran = await waiting

    expect(ran.outcome.result).toBe('passed')
  })

  it('take no claim for a script in a worktree, even at the limit', async () => {
    const root = project()
    const { runner, queued } = await limited(root, 2)
    await runner.run(featureStep())
    await runner.run(step())

    await runner.readyWorkingCopy({ feature: id.FEATURE, ticket: SECOND, baseBranch: id.MAIN_BRANCH })

    expect(queued('invoices-02')).toEqual([])
    expect(existsSync(claim(root, 'ticket.invoices-02.lock'))).toBe(false)
  })

  it('free the claim a second runner of the same process adopted once it parks the ticket', async () => {
    const root = project()
    const first = await limited(root, 2)
    await first.runner.run(featureStep())
    await first.runner.run(step())
    const second = await limited(root, 2)
    await second.runner.run(step({ attempt: 2 }))

    await second.runner.park(id.FEATURE, id.FIRST_TICKET)

    expect(existsSync(claim(root, 'ticket.invoices-01.lock'))).toBe(false)
  })

  it('replace a stale claim whose pid this process now has, rather than adopt it', async () => {
    const root = project()
    writeClaim(root, { file: 'ticket.invoices-01.lock', pid: process.pid })
    writeFileSync(
      claim(root, 'ticket.invoices-01.lock'),
      JSON.stringify({ pid: process.pid, since: '2000-01-01T00:00:00.000Z' }),
    )
    const { runner } = await limited(root, 2)
    await runner.run(featureStep())

    await runner.run(step())

    expect(readFileSync(claim(root, 'ticket.invoices-01.lock'), 'utf8')).not.toContain('2000-01-01')
  })

  it('count the worktree of a rejoined step, so the next ticket queues at the limit', async ({ expect }) => {
    const root = project()
    const first = await limitedUnder(root, { limit: 2, supervisor: 'tmux' })
    await first.runner.run(featureStep())
    await first.runner.run(step())
    writeClaim(root, { file: 'ticket.invoices-01.lock', pid: deadPid() })
    const resumed = await limited(root, 2)

    await resumed.runner.rejoin(step())
    void resumed.runner.run(step({ ticket: SECOND }))

    expect(JSON.parse(readFileSync(claim(root, 'ticket.invoices-01.lock'), 'utf8')).pid).toBe(process.pid)
    await expect
      .poll(() => resumed.queued('invoices-02'))
      .toEqual(['invoices-02 is queued for a workspace slot: place 1 of 1'])
    await resumed.runner.stopAttached()
  })

  it('start no queued ticket once the run is stopped, even when a slot frees', async ({ expect }) => {
    const root = project()
    const { runner, queued } = await limited(root, 2)
    await runner.run(featureStep())
    await runner.run(step())
    let settled = false
    void runner.run(step({ ticket: SECOND })).finally(() => {
      settled = true
    })
    await expect.poll(() => queued('invoices-02')).toHaveLength(1)

    await runner.stopAttached()
    await runner.park(id.FEATURE, id.FIRST_TICKET)
    const other = await limited(root, 2)
    await other.runner.run(featureStep({ attempt: 2 }))

    expect(existsSync(claim(root, 'ticket.invoices-02.lock'))).toBe(false)
    expect(existsSync(join(root, SCRATCH, 'worktrees', 'invoices-02'))).toBe(false)
    expect(settled).toBe(false)
  })

  it('let a stopped run park its feature while the feature still queues, and never settle its step', async ({
    expect,
  }) => {
    const root = project()
    writeClaim(root, { file: 'feature.orders.lock', pid: process.pid })
    const { runner, queued } = await limited(root, 2)
    let settled = false
    void runner.run(featureStep()).finally(() => {
      settled = true
    })
    await expect.poll(() => queued('invoices')).toEqual(['invoices is queued for a workspace slot: place 1 of 1'])

    await runner.stopAttached()
    const parked = await runner.parkFeature(id.FEATURE, { archived: false }).then(() => 'parked')

    expect(parked).toBe('parked')
    expect(settled).toBe(false)
    expect(existsSync(claim(root, 'feature.invoices.lock'))).toBe(false)
  })

  it('leave the claim another process took since when a second runner that adopted it parks the ticket', async () => {
    const root = project()
    const first = await limited(root, 2)
    await first.runner.run(featureStep())
    await first.runner.run(step())
    const second = await limited(root, 2)
    await second.runner.run(step({ attempt: 2 }))
    writeClaim(root, { file: 'ticket.invoices-01.lock', pid: process.ppid })

    await second.runner.park(id.FEATURE, id.FIRST_TICKET)

    expect(JSON.parse(readFileSync(claim(root, 'ticket.invoices-01.lock'), 'utf8')).pid).toBe(process.ppid)
  })
})

describe.concurrent('the slot of a feature launched on this machine', () => {
  const slotOf = (root: string, limit = 6) =>
    new LocalWorkspaceSlots({ root, scratch: SCRATCH }, { limit }).ofFeature(id.FEATURE)

  it('counts the claims held, with its limit', async () => {
    const root = project()
    writeClaim(root, { file: 'feature.orders.lock', pid: process.pid })

    const slot = slotOf(root, 4)

    expect(slot.limit).toBe(4)
    expect(await slot.held()).toEqual({ features: 1, total: 1 })
  })

  it('takes the claim of its feature, and hands it to the run session it starts', async () => {
    const root = project()
    const slot = slotOf(root)

    await slot.take()
    const taken = JSON.parse(readFileSync(claim(root, 'feature.invoices.lock'), 'utf8')).pid
    slot.handOver(process.ppid)

    expect(taken).toBe(process.pid)
    expect(JSON.parse(readFileSync(claim(root, 'feature.invoices.lock'), 'utf8')).pid).toBe(process.ppid)
  })

  it('gives the claim back on release', async () => {
    const root = project()
    const slot = slotOf(root)

    await slot.take()
    slot.release()

    expect(existsSync(claim(root, 'feature.invoices.lock'))).toBe(false)
  })

  it('refuses to take the claim of its feature while another live process holds it, saying who drives it', async () => {
    const root = project()
    writeClaim(root, { file: 'feature.invoices.lock', pid: process.ppid })

    await expect(slotOf(root).take()).rejects.toThrow(
      new RegExp(`^feature invoices is driven by process ${process.ppid} since `),
    )
    await expect(slotOf(root).take()).rejects.toBeInstanceOf(FeatureHeldError)
  })

  it('takes the claim of its feature once the process that held it is gone', async () => {
    const root = project()
    writeClaim(root, { file: 'feature.invoices.lock', pid: deadPid() })

    await slotOf(root).take()

    expect(JSON.parse(readFileSync(claim(root, 'feature.invoices.lock'), 'utf8')).pid).toBe(process.pid)
  })
})

describe('the slot of a feature handed over to its run session', () => {
  it('leaves nothing to run at this process’s exit once its claim is handed over', async () => {
    const root = project()
    const slot = new LocalWorkspaceSlots({ root, scratch: SCRATCH }, { limit: 6 }).ofFeature(id.FEATURE)
    const before = process.listeners('exit')

    await slot.take()
    const added = process.listeners('exit').filter((listener) => !before.includes(listener))
    slot.handOver(process.ppid)

    expect(process.listeners('exit').filter((listener) => added.includes(listener))).toEqual([])
  })
})
