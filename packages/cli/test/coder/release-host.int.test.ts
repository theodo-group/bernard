import { execFileSync, spawn } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ActorId } from '@bernard/contracts/actor-id'
import { DEFAULT_BRANCH_NAMING } from '@bernard/contracts/config/branch-naming'
import { FeatureName, TicketId } from '@bernard/contracts/ids'
import { jsonlTelemetry } from '@bernard/telemetry/jsonl'
import { aLaunch } from '@bernard/testing/step'
import { beforeEach, describe, expect, it } from 'vitest'
import { spawnDetached } from '#cli/adapters/coder/host-release.ts'
import { createCoderRunner } from '#cli/adapters/coder/runner.ts'
import type { RunnerEvent } from '#cli/runners/runner.ts'
import { createSecrets } from '#cli/secrets.ts'
import { coderEnv, fakeCoder, workspace as fakeWorkspace, remoteOf } from '#cli-test/helpers/fakes/coder.ts'
import { IDENTITY } from '#cli-test/helpers/fakes/coder-runner.ts'
import { driver } from '#cli-test/helpers/fakes/driver.ts'
import { OUTLIVES_THE_TEST } from '#cli-test/helpers/machine/processes.ts'
import { SUPERVISORS } from '#cli-test/helpers/machine/supervisors.ts'
import { written } from '#cli-test/helpers/runs/changes.ts'

let dir: string

beforeEach(() => {
  dir = fakeCoder()
})

const FEATURE = FeatureName.parse('demo')
const ORCHESTRATOR = 4242

function hostedRunner(
  hostName: string | undefined,
  {
    pid = ORCHESTRATOR,
    supervisor = 'none',
    stopGraceSeconds,
  }: { pid?: number; supervisor?: 'none' | 'tmux'; stopGraceSeconds?: number } = {},
) {
  const events: RunnerEvent[] = []
  const said: string[] = []
  const waiters: Parameters<typeof spawnDetached>[0][] = []
  const runner = createCoderRunner(
    { template: 'bernard', repo: remoteOf(dir), supervisor },
    {
      context: {
        naming: DEFAULT_BRANCH_NAMING,
        driver,
        launchOf: () => aLaunch(),
        telemetry: jsonlTelemetry(join(dir, 'runs')).start(IDENTITY),
        features: 'docs/features',
        root: dir,
        scratch: 'tmp/factory',
        env: { ...coderEnv(dir), ...(hostName !== undefined && { CODER_WORKSPACE_NAME: hostName }) },
        secrets: createSecrets([]),
        pollMs: 50,
        onEvent: (event) => events.push(event),
        onFatal: () => {},
      },
      setup: { yes: true, env: {}, say: (line) => said.push(line) },
      supervisors: SUPERVISORS,
      host: { pid, spawn: (waiter) => waiters.push(waiter), stopGraceSeconds },
    },
  )
  return { runner, events, said, waiters }
}

const recorded = (name: string) => () => {
  const file = join(dir, name)
  return existsSync(file) ? readFileSync(file, 'utf8').trim().split('\n') : []
}
const deleted = recorded('deleted')
const stopped = recorded('stopped')

const LOCK = () => join(dir, 'tmp/factory/locks/demo.lock')
const LATEST = () => join(dir, 'tmp/factory/park-demo-plan.pid')

const exited = (waiter: Parameters<typeof spawnDetached>[0]) =>
  new Promise<number | null>((resolve) => {
    spawn(waiter.command, waiter.args, { env: waiter.env, stdio: 'ignore' }).on('close', resolve)
  })

const STOP_GRACE = 5000

const STEP = { name: 'build-1', script: '' }

function runStepIn(folder: string): () => void {
  const script = join(folder, 'step.sh')
  writeFileSync(script, `${OUTLIVES_THE_TEST}\n`)
  const options = { cwd: folder, env: { PATH: coderEnv(dir).PATH } }
  execFileSync('bash', ['-c', SUPERVISORS.tmux.start({ ...STEP, script })], options)
  return () => execFileSync('bash', ['-c', SUPERVISORS.tmux.stop(STEP)], options)
}

describe('the Coder runner releases the feature’s workspace', () => {
  beforeEach(() => {
    fakeWorkspace(dir, { name: 'demo-plan', branch: 'feat/demo' })
  })

  it('at once when the run is not driven from it', async () => {
    const { runner, waiters } = hostedRunner(undefined)

    await runner.releaseFeature(FEATURE, { archived: true, pushed: true })

    expect(deleted()).toEqual(['demo-plan'])
    expect(waiters).toEqual([])
  })

  it('at once when the run is driven from another workspace', async () => {
    const { runner, waiters } = hostedRunner('demo-01')

    await runner.releaseFeature(FEATURE, { archived: true, pushed: true })

    expect(deleted()).toEqual(['demo-plan'])
    expect(waiters).toEqual([])
  })

  it('once the run has exited, when it is driven from it and archived', async () => {
    const { runner, events, said, waiters } = hostedRunner('demo-plan')

    await runner.releaseFeature(FEATURE, { archived: true, pushed: true })

    expect(deleted()).toEqual([])
    expect(waiters).toEqual([
      {
        command: 'sh',
        args: ['-c', expect.stringContaining('coder delete "$2" --yes'), 'release', String(ORCHESTRATOR), 'demo-plan'],
        log: join(dir, 'tmp/factory/release-demo-plan.log'),
        env: expect.objectContaining({ CODER_WORKSPACE_NAME: 'demo-plan' }),
      },
    ])
    expect(events.filter((event) => !('workId' in event))).toEqual([])
    expect(said).toEqual(['workspace demo-plan is deleted once this run has exited'])
  })

  it('never, with the way to delete it, when it is driven from it and not archived', async () => {
    const { runner, events, waiters } = hostedRunner('demo-plan')

    await runner.releaseFeature(FEATURE, { archived: false, pushed: true })

    expect(deleted()).toEqual([])
    expect(waiters).toEqual([])
    expect(events.filter((event) => !('workId' in event))).toEqual([
      {
        type: 'warning',
        message:
          "workspace demo-plan is kept: it holds this run's trace. Delete it with `coder delete demo-plan --yes`",
      },
    ])
  })

  it('never, with what it holds, when it is driven from it and a record was not pushed', async () => {
    const { runner, events, waiters } = hostedRunner('demo-plan')

    await runner.releaseFeature(FEATURE, { archived: true, pushed: false })

    expect(deleted()).toEqual([])
    expect(waiters).toEqual([])
    expect(events.filter((event) => !('workId' in event))).toEqual([
      {
        type: 'warning',
        message:
          'workspace demo-plan is kept: it holds records that are not pushed to the remote. Once they are, delete it with `coder delete demo-plan --yes`',
      },
    ])
  })
})

describe('the detached waiter', () => {
  const afterGrace = 3000

  it('deletes the workspace only after the process it waits for has exited, and the grace', async () => {
    const orchestrator = spawn('sleep', ['1'], { stdio: 'ignore' })
    const exited = new Promise<number>((resolve) => {
      orchestrator.on('close', () => resolve(Date.now()))
    })
    const { runner, waiters } = hostedRunner('demo-plan', { pid: orchestrator.pid ?? 0 })
    fakeWorkspace(dir, { name: 'demo-plan', branch: 'feat/demo' })
    await runner.releaseFeature(FEATURE, { archived: true, pushed: true })

    for (const waiter of waiters) {
      spawnDetached(waiter)
    }

    const closedAt = await exited
    expect(deleted()).toEqual([])
    await written(join(dir, 'deleted'))
    expect(deleted()).toEqual(['demo-plan'])
    expect(Date.now() - closedAt).toBeGreaterThanOrEqual(afterGrace - 100)
  })
})

describe('the Coder runner parks the workspaces of a feature over undone', () => {
  beforeEach(() => {
    fakeWorkspace(dir, { name: 'demo-plan', branch: 'feat/demo' })
  })

  it('stops the feature’s workspace at once, and the running ticket workspaces it holds, when the run is not driven from it', async () => {
    fakeWorkspace(dir, { name: 'demo-01', branch: 'ticket/demo-01' })
    fakeWorkspace(dir, { name: 'demo-02', branch: 'ticket/demo-02' })
    const { runner, waiters } = hostedRunner(undefined)
    await runner.readyWorkingCopy({ actorId: ActorId.forTicket(FEATURE, TicketId.parse('01')) })

    await runner.parkFeature(FEATURE, { archived: true })

    expect(stopped().sort()).toEqual(['demo-01', 'demo-plan'])
    expect(deleted()).toEqual([])
    expect(waiters).toEqual([])
  })

  it('stops the running ticket workspaces it holds at once, and its own once the run has exited, when it is driven from it', async () => {
    fakeWorkspace(dir, { name: 'demo-01', branch: 'ticket/demo-01' })
    const { runner, events, said, waiters } = hostedRunner('demo-plan')
    await runner.readyWorkingCopy({ actorId: ActorId.forTicket(FEATURE, TicketId.parse('01')) })

    await runner.parkFeature(FEATURE, { archived: true })

    expect(stopped()).toEqual(['demo-01'])
    expect(waiters).toEqual([
      {
        command: 'sh',
        args: [
          '-c',
          expect.stringContaining('coder stop "$2" --yes'),
          'park',
          String(ORCHESTRATOR),
          'demo-plan',
          LOCK(),
          '1800',
          dir,
          LATEST(),
        ],
        log: join(dir, 'tmp/factory/park-demo-plan.log'),
        env: expect.objectContaining({ CODER_WORKSPACE_NAME: 'demo-plan' }),
      },
    ])
    expect(events.filter((event) => event.type === 'warning')).toEqual([])
    expect(said).toEqual([
      'workspace demo-plan is stopped 30 min after this run has exited, unless a run drives its feature by then',
    ])
  })

  it('keeps running a ticket workspace where a step of the tmux supervisor still runs, and stops the others', async () => {
    fakeWorkspace(dir, { name: 'demo-01', branch: 'ticket/demo-01' })
    fakeWorkspace(dir, { name: 'demo-02', branch: 'ticket/demo-02' })
    const { runner, events } = hostedRunner(undefined, { supervisor: 'tmux' })
    await runner.readyWorkingCopy({ actorId: ActorId.forTicket(FEATURE, TicketId.parse('01')) })
    await runner.readyWorkingCopy({ actorId: ActorId.forTicket(FEATURE, TicketId.parse('02')) })
    const endStep = runStepIn(join(dir, 'workspaces/demo-01/work'))

    try {
      await runner.parkFeature(FEATURE, { archived: true })
    } finally {
      endStep()
    }

    expect(stopped().sort()).toEqual(['demo-02', 'demo-plan'])
    expect(events.filter((event) => event.type === 'warning')).toEqual([
      {
        type: 'warning',
        message: 'workspace demo-01 is kept running: a step still runs in it, which a resumed run follows',
      },
    ])
  })

  it('keeps running the feature’s workspace where a step of the tmux supervisor still runs', async () => {
    const { runner } = hostedRunner(undefined, { supervisor: 'tmux' })
    const endStep = runStepIn(join(dir, 'workspaces/demo-plan/work'))

    try {
      await runner.parkFeature(FEATURE, { archived: true })
    } finally {
      endStep()
    }

    expect(stopped()).toEqual([])
  })

  it('stops, never deletes, its own workspace when the run’s trace is not archived, saying it keeps the trace', async () => {
    const { runner, events, waiters } = hostedRunner('demo-plan')

    await runner.parkFeature(FEATURE, { archived: false })

    expect(waiters.map(({ args }) => args.slice(2))).toEqual([
      ['park', String(ORCHESTRATOR), 'demo-plan', LOCK(), '1800', dir, LATEST()],
    ])
    expect(events.filter((event) => event.type === 'warning')).toEqual([
      { type: 'warning', message: "workspace demo-plan is stopped, never deleted: it holds this run's trace" },
    ])
  })

  it('spawns one waiter when the run parks it again, as a stalled run that then throws or is signalled does', async () => {
    const { runner, waiters } = hostedRunner('demo-plan')

    await runner.parkFeature(FEATURE, { archived: true })
    await runner.parkFeature(FEATURE, { archived: false })

    expect(waiters).toHaveLength(1)
  })

  it('spawns no stop once the run released the delivered feature', async () => {
    const { runner, waiters } = hostedRunner('demo-plan')

    await runner.releaseFeature(FEATURE, { archived: true, pushed: true })
    await runner.parkFeature(FEATURE, { archived: true })

    expect(waiters.map(({ args }) => args[2])).toEqual(['release'])
  })
})

describe('the detached waiter of a parked feature', () => {
  async function exitedProcess() {
    const gone = spawn('true')
    await new Promise((resolve) => gone.on('close', resolve))
    return gone
  }

  async function parkedWaiter(orchestrator: number, supervisor: 'none' | 'tmux' = 'none') {
    mkdirSync(join(dir, 'tmp/factory'), { recursive: true })
    if (!existsSync(join(dir, 'workspaces/demo-plan'))) {
      fakeWorkspace(dir, { name: 'demo-plan', branch: 'feat/demo' })
    }
    const { runner, waiters } = hostedRunner('demo-plan', { pid: orchestrator, supervisor, stopGraceSeconds: 5 })
    await runner.parkFeature(FEATURE, { archived: false })
    const [waiter] = waiters
    if (waiter === undefined) {
      throw new Error('no waiter was spawned')
    }
    return waiter
  }

  const holdLock = (pid: number) => {
    mkdirSync(join(dir, 'tmp/factory/locks'), { recursive: true })
    writeFileSync(LOCK(), JSON.stringify({ pid, since: '2026-12-23T08:00:00.000Z' }))
  }

  it('stops the workspace only after the process it waits for has exited, and the grace, and deletes nothing', async () => {
    const orchestrator = spawn('sleep', ['1'], { stdio: 'ignore' })
    const closed = new Promise<number>((resolve) => {
      orchestrator.on('close', () => resolve(Date.now()))
    })
    const waiter = await parkedWaiter(orchestrator.pid ?? 0)

    const waited = exited(waiter)
    const closedAt = await closed
    expect(stopped()).toEqual([])
    await waited

    expect(stopped()).toEqual(['demo-plan'])
    expect(deleted()).toEqual([])
    expect(Date.now() - closedAt).toBeGreaterThanOrEqual(STOP_GRACE - 100)
  })

  it('stops the workspace when the feature’s lock names a process that is gone', async () => {
    const gone = await exitedProcess()
    holdLock(gone.pid ?? 0)
    const waiter = await parkedWaiter(gone.pid ?? 0)

    await exited(waiter)

    expect(stopped()).toEqual(['demo-plan'])
  })

  it('leaves the workspace running when a step of the tmux supervisor still runs in the run’s folder', async () => {
    const gone = await exitedProcess()
    const waiter = await parkedWaiter(gone.pid ?? 0, 'tmux')
    const endStep = runStepIn(dir)

    try {
      await exited(waiter)
    } finally {
      endStep()
    }

    expect(stopped()).toEqual([])
    expect(deleted()).toEqual([])
  })

  it('stops the workspace under the tmux supervisor when no step runs', async () => {
    const gone = await exitedProcess()
    const waiter = await parkedWaiter(gone.pid ?? 0, 'tmux')

    await exited(waiter)

    expect(stopped()).toEqual(['demo-plan'])
  })

  it('leaves the stop to the waiter of a later run, which stops once that run has ended undone', async ({
    onTestFinished,
  }) => {
    const [earlier, later] = [spawn('cat'), spawn('cat')]
    onTestFinished(() => {
      earlier.kill('SIGKILL')
      later.kill('SIGKILL')
    })
    const waited = exited(await parkedWaiter(earlier.pid ?? 0))
    const earlierWaiter = await written(LATEST())
    const laterWaited = exited(await parkedWaiter(later.pid ?? 0))
    await written(LATEST(), (latest) => latest !== '' && latest !== earlierWaiter)

    earlier.stdin.end()
    await waited
    expect(stopped()).toEqual([])
    later.stdin.end()
    await laterWaited

    expect(stopped()).toEqual(['demo-plan'])
  })

  it('leaves the workspace running when a live process holds the feature’s lock as it wakes', async () => {
    const gone = await exitedProcess()
    holdLock(process.pid)
    const waiter = await parkedWaiter(gone.pid ?? 0)

    await exited(waiter)

    expect(stopped()).toEqual([])
    expect(deleted()).toEqual([])
  })
})
