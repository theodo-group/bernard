import { type ChildProcess, spawn } from 'node:child_process'
import { once } from 'node:events'
import { waiting } from '@bernard/testing/waits'
import { afterEach, describe, it, type TestContext, vi } from 'vitest'
import { exec, stoppable } from '#cli/processes/process.ts'
import { alive, gone, killLeft, killLeftGroup, OUTLIVES_THE_TEST } from '#cli-test/helpers/machine/processes.ts'

const KILL_GRACE = 100
const LONG_GRACE = 60_000
const TIMEOUT = 200
const IGNORES_SIGTERM = 'trap "" TERM; echo $$; while :; do sleep 0.1; done'

afterEach(() => {
  vi.useRealTimers()
})

// WARNING: the timeout runs on a clock that stands still until the command has printed, so that a slow start never uses it up.
async function timedOutOncePrinted(script: string) {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  const output = Promise.withResolvers<string>()
  const ended = exec('bash', {
    args: ['-c', script],
    timeout: TIMEOUT,
    killGrace: KILL_GRACE,
    onOutput: output.resolve,
  })
  const printed = await waiting(
    () => 'the first output of the command',
    () => output.promise,
  )
  vi.advanceTimersByTime(TIMEOUT)
  return { printed, ended }
}

describe('a command run with a timeout', () => {
  it('kills a timed-out command that ignores SIGTERM once the grace is over', async ({ expect, onTestFinished }) => {
    const { printed, ended } = await timedOutOncePrinted(IGNORES_SIGTERM)
    onTestFinished(() => killLeft(Number(printed)))
    vi.advanceTimersByTime(KILL_GRACE - 1)
    expect(alive(Number(printed))).toBe(true)
    expect(vi.getTimerCount()).toBe(1)
    vi.advanceTimersByTime(1)
    const result = await ended
    expect(result.timedOut).toBe(true)
    expect(result.stdout).toBe(printed)
    expect(result.code).toBe(137)
  })

  it('kills an aborted command that ignores SIGTERM once the grace is over', async ({ expect, onTestFinished }) => {
    const abort = new AbortController()
    const running = exec('bash', {
      args: ['-c', IGNORES_SIGTERM],
      signal: abort.signal,
      killGrace: KILL_GRACE,
      onOutput: (pid) => {
        onTestFinished(() => killLeft(Number(pid)))
        abort.abort()
      },
    })
    const result = await running
    expect(result.timedOut).toBe(false)
    expect(result.code).toBe(137)
  })

  it('stops a timed-out command, though a child of it holds its output', async ({ expect, onTestFinished }) => {
    // WARNING: started by a subshell that has ended, so that it is out of the command's tree: only closing the output ends the command.
    const { printed, ended } = await timedOutOncePrinted(
      `exec 3>&1; holder=$(${OUTLIVES_THE_TEST} >&3 & echo $!); echo $holder; ${OUTLIVES_THE_TEST}; true`,
    )
    onTestFinished(() => killLeft(Number(printed)))
    const result = await ended
    expect(result.timedOut).toBe(true)
    expect(result.stdout).toBe(printed)
    expect(alive(Number(printed))).toBe(true)
  })

  it('kills the children of a timed-out command too', async ({ expect, onTestFinished }) => {
    const { printed, ended } = await timedOutOncePrinted(`${OUTLIVES_THE_TEST} & echo $!; wait`)
    const sleeping = Number(printed)
    onTestFinished(() => killLeft(sleeping))
    const result = await ended
    expect(result.timedOut).toBe(true)
    expect(sleeping).toBeGreaterThan(0)
    await gone(sleeping)
  })
})

describe('a command stopped on Windows', () => {
  async function aTree(
    onTestFinished: TestContext['onTestFinished'],
  ): Promise<{ child: ChildProcess; sleeping: number }> {
    const child = spawn('bash', ['-c', `(trap "" TERM; ${OUTLIVES_THE_TEST}) & echo $!; wait`], { detached: true })
    onTestFinished(() => killLeftGroup(Number(child.pid)))
    const [line] = await once(child.stdout, 'data')
    return { child, sleeping: Number(String(line).trim()) }
  }

  it('kills the command and every process it started with taskkill', async ({ expect, onTestFinished }) => {
    const { child, sleeping } = await aTree(onTestFinished)
    const exited = once(child, 'exit')
    const calls: string[][] = []
    const taskkill = (command: string, args: string[]) => {
      calls.push([command, ...args])
      process.kill(-Number(args[1]), 'SIGKILL')
      return 'SUCCESS'
    }
    const { stop, settle } = stoppable(child, { killGrace: LONG_GRACE, host: { platform: 'win32', run: taskkill } })

    stop()
    settle()

    await exited
    expect(calls).toEqual([['taskkill', '/PID', String(child.pid), '/T', '/F']])
    await gone(sleeping)
  })

  it('runs no taskkill on a command that has already exited', async ({ expect }) => {
    const child = spawn('bash', ['-c', 'true'])
    await once(child, 'exit')
    const calls: string[][] = []
    const taskkill = (command: string, args: string[]) => {
      calls.push([command, ...args])
      return 'SUCCESS'
    }
    const { stop, settle } = stoppable(child, { killGrace: LONG_GRACE, host: { platform: 'win32', run: taskkill } })

    stop()
    settle()

    expect(calls).toEqual([])
  })

  it('still stops the command when taskkill fails', async ({ expect, onTestFinished }) => {
    const { child } = await aTree(onTestFinished)
    const exited = once(child, 'exit')
    const failing = () => {
      throw Object.assign(new Error('Command failed'), { status: 1 })
    }
    const { stop, settle } = stoppable(child, { killGrace: LONG_GRACE, host: { platform: 'win32', run: failing } })

    stop()
    settle()

    await exited
    expect(child.signalCode).toBe('SIGTERM')
  })
})
