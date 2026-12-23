import { type ChildProcess, spawn } from 'node:child_process'
import { once } from 'node:events'
import { describe, expect, it } from 'vitest'
import { exec, stoppable } from '#cli/processes/process.ts'

const KILL_GRACE = 100
const LONG_GRACE = 60_000
const IGNORES_SIGTERM = ['-c', 'trap "" TERM; echo ready; while :; do sleep 0.1; done']

describe.concurrent('a command run with a timeout', () => {
  it(
    'kills a timed-out command that ignores SIGTERM once the grace is over',
    async () => {
      const started = Date.now()
      const result = await exec('bash', { args: IGNORES_SIGTERM, timeout: 200, killGrace: KILL_GRACE })
      expect(result.timedOut).toBe(true)
      expect(result.stdout).toBe('ready\n')
      expect(Date.now() - started).toBeLessThan(KILL_GRACE + 1_500)
    },
    KILL_GRACE + 5_000,
  )

  it(
    'kills an aborted command that ignores SIGTERM once the grace is over',
    async () => {
      const abort = new AbortController()
      const running = exec('bash', {
        args: IGNORES_SIGTERM,
        signal: abort.signal,
        killGrace: KILL_GRACE,
        onOutput: () => abort.abort(),
      })
      const result = await running
      expect(result.timedOut).toBe(false)
      expect(result.code).toBe(137)
    },
    KILL_GRACE + 5_000,
  )

  it('stops a timed-out command, though a child of it holds its output', async () => {
    const started = Date.now()
    const result = await exec('bash', {
      args: ['-c', 'echo ready; sleep 30; true'],
      timeout: 300,
      killGrace: KILL_GRACE,
    })
    expect(result.timedOut).toBe(true)
    expect(result.stdout).toBe('ready\n')
    expect(Date.now() - started).toBeLessThan(5_000)
  })

  it('kills the children of a timed-out command too', async ({ expect }) => {
    const result = await exec('bash', {
      args: ['-c', 'sleep 30 & echo $!; wait'],
      timeout: 300,
      killGrace: KILL_GRACE,
    })
    const sleeping = Number(result.stdout.trim())
    expect(result.timedOut).toBe(true)
    await expect.poll(() => alive(sleeping)).toBe(false)
  })
})

describe('a command stopped on Windows', () => {
  async function aTree(): Promise<{ child: ChildProcess; sleeping: number }> {
    const child = spawn('bash', ['-c', '(trap "" TERM; sleep 30) & echo $!; wait'], { detached: true })
    const [line] = await once(child.stdout, 'data')
    return { child, sleeping: Number(String(line).trim()) }
  }

  it('kills the command and every process it started with taskkill', async ({ expect }) => {
    const { child, sleeping } = await aTree()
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
    await expect.poll(() => alive(sleeping)).toBe(false)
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

  it('still stops the command when taskkill fails', async ({ expect }) => {
    const { child, sleeping } = await aTree()
    const exited = once(child, 'exit')
    const failing = () => {
      throw Object.assign(new Error('Command failed'), { status: 1 })
    }
    const { stop, settle } = stoppable(child, { killGrace: LONG_GRACE, host: { platform: 'win32', run: failing } })

    stop()
    settle()

    await exited
    expect(child.signalCode).toBe('SIGTERM')
    process.kill(sleeping, 'SIGKILL')
  })
})

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}
