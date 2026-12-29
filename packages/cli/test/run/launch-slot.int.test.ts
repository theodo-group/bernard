import { execFileSync } from 'node:child_process'
import { FeatureName } from '@bernard/contracts/ids'
import { tempFolder } from '@bernard/testing/temp-folder'
import { describe, expect, it, vi } from 'vitest'
import { startedIn } from '#cli/run/launch.ts'
import type { RunSession, RunSessionStart, RunStart } from '#cli/runners/run-host.ts'
import type { Preflight } from '#cli/session/preflight.ts'

function launched(started: () => Promise<RunSessionStart>, { maxWorkspaces }: { maxWorkspaces?: number } = {}) {
  const cwd = tempFolder('launch-')
  execFileSync('git', ['init', '-q'], { cwd })
  execFileSync('git', ['config', 'user.name', 'Alice'], { cwd })
  const startRun = vi.fn((_session: RunSession, _start: RunStart) => started())
  const slot = { handOver: vi.fn(), release: vi.fn() }
  const checked: Preflight = {
    feature: FeatureName.parse('invoices'),
    session: {
      host: {
        where: 'here',
        startRun,
        attach: async () => 0,
        driver: async () => undefined,
        stop: async () => undefined,
      },
      feature: FeatureName.parse('invoices'),
      log: 'run.log',
      lock: 'invoices.lock',
      forwarding: 'run-sessions',
      pid: 'run-session.pid',
      exit: 'run-session.exit',
    },
    log: 'run.log',
    credentials: { TOKEN: 'secret' },
    restartAttached: false,
    slot,
    maxWorkspaces,
  }
  const start = () =>
    startedIn(checked, {
      options: { cwd, env: {} },
      args: ['run', 'invoices'],
      forwarded: {},
    })
  return { start, slot, startRun }
}

describe('a run session started with a launch slot', () => {
  it('receives the slot of the launch, handed over to its process', async () => {
    const { start, slot } = launched(async () => ({ state: 'driving', pid: 4242, ended: async () => 0 }))

    await start()

    expect(slot.handOver).toHaveBeenCalledExactlyOnceWith(4242)
    expect(slot.release).not.toHaveBeenCalled()
  })

  it('is told who launched it, and the limit of workspaces', async () => {
    const { start, startRun } = launched(async () => ({ state: 'driving', pid: 4242, ended: async () => 0 }), {
      maxWorkspaces: 3,
    })

    await start()

    expect(startRun.mock.calls[0]?.[1].forwarded).toEqual({
      TOKEN: 'secret',
      BERNARD_STARTED_BY: 'Alice',
      BERNARD_MAX_WORKSPACES: '3',
      BERNARD_LAUNCHED_BY: String(process.pid),
    })
  })

  it('gives the slot back when it exits at once', async () => {
    const { start, slot } = launched(async () => ({ state: 'exited', code: 2, log: 'run.log' }))

    await expect(start()).resolves.toMatchObject({ state: 'exited' })

    expect(slot.release).toHaveBeenCalledOnce()
    expect(slot.handOver).not.toHaveBeenCalled()
  })

  it('gives the slot back when it cannot be started', async () => {
    const { start, slot } = launched(async () => {
      throw new Error('tmux is not installed')
    })

    await expect(start()).rejects.toThrow('tmux is not installed')

    expect(slot.release).toHaveBeenCalledOnce()
    expect(slot.handOver).not.toHaveBeenCalled()
  })
})
