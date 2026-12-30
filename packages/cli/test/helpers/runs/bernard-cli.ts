import { type ChildProcessByStdio, spawn } from 'node:child_process'
import type { Readable } from 'node:stream'
import { fileURLToPath } from 'node:url'
import { heard, waiting } from '@bernard/testing/waits'
import { anyOf, changesIn, outputOf } from './changes.ts'

const BIN = fileURLToPath(new URL('../../../../../dist/bin.mjs', import.meta.url))

export interface Finished {
  status: number | null
  stdout: string
  stderr: string
  output: string
}

export interface Started {
  child: ChildProcessByStdio<null, Readable, Readable>
  output: () => string
  closed: Promise<{ code: number | null; signal: NodeJS.Signals | null }>
  until: (done: () => boolean | Promise<boolean>, within: { what: string; timeout: number }) => Promise<void>
  reached: (done: () => boolean | Promise<boolean>, on: { what: string; signals: string[] }) => Promise<void>
}

export interface BernardCli {
  bernard: (args: string[], env?: Record<string, string>) => Promise<Finished>
  start: (args: string[], env?: Record<string, string>) => Started
  crash: (started: Started) => Promise<void>
  stopAll: () => Promise<void>
}

export function bernardCli(cwd: string, env: Record<string, string>): BernardCli {
  const all = new Map<Started, Promise<unknown>>()

  const start = (args: string[], extra: Record<string, string> = {}): Started => {
    // WARNING: each process leads a process group of its own, with the sessions it starts, so that crash and stopAll
    // kill them all, as a closed terminal does, and leave no session behind to load the machine.
    const child = spawn(process.execPath, [BIN, ...args, '--cwd', cwd], {
      env: { ...env, ...extra },
      detached: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let output = ''
    child.stdout.on('data', (chunk) => {
      output += chunk
    })
    child.stderr.on('data', (chunk) => {
      output += chunk
    })
    const ending = new Promise<{ code: number | null; signal: NodeJS.Signals | null }>((resolve) =>
      child.once('close', (code, signal) => resolve({ code, signal })),
    )
    let ended = false
    void ending.then(() => {
      ended = true
    })
    const failure = (why: string) => `bernard ${args.join(' ')} ${why}:\n${output}`
    const until: Started['until'] = (done, within) => waitUntil(done, { ...within, ended: () => ended, failure })
    const reached: Started['reached'] = (done, { what, signals }) =>
      heard(
        async () => {
          const endedBefore = ended
          const reachedIt = await done()
          if (!reachedIt && endedBefore) {
            throw new Error(failure(`ended before ${what}`))
          }
          return reachedIt
        },
        {
          what: () => failure(`to reach ${what}`),
          subscribe: anyOf(outputOf(child), ...signals.map((folder) => changesIn(folder))),
        },
      )
    const started = {
      child,
      output: () => output,
      get closed() {
        return waiting(
          () => failure('to end'),
          () => ending,
        )
      },
      until,
      reached,
    }
    all.set(started, ending)
    return started
  }

  const bernard = async (args: string[], extra: Record<string, string> = {}): Promise<Finished> => {
    const started = start(args, extra)
    let stdout = ''
    let stderr = ''
    started.child.stdout.on('data', (chunk) => {
      stdout += chunk
    })
    started.child.stderr.on('data', (chunk) => {
      stderr += chunk
    })
    const { code } = await started.closed
    return { status: code, stdout, stderr, output: started.output() }
  }

  const crash = async (started: Started) => {
    killGroup(started)
    // WARNING: not started.closed, which rejects at once in a test that timed out: the cleanup must still wait for the end.
    await all.get(started)
  }

  return {
    bernard,
    start,
    crash,
    stopAll: async () => {
      await Promise.all([...all.keys()].map(crash))
    },
  }
}

async function waitUntil(
  done: () => boolean | Promise<boolean>,
  {
    what,
    timeout,
    ended,
    failure,
  }: { what: string; timeout: number; ended: () => boolean; failure: (why: string) => string },
): Promise<void> {
  const deadline = Date.now() + timeout
  for (;;) {
    const endedBefore = ended()
    if (await done()) {
      return
    }
    if (endedBefore) {
      throw new Error(failure(`ended before ${what}`))
    }
    if (Date.now() > deadline) {
      throw new Error(failure(`did not reach ${what} within ${timeout} ms`))
    }
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
}

function killGroup({ child }: Started) {
  if (child.pid === undefined) {
    return
  }
  try {
    process.kill(-child.pid, 'SIGKILL')
  } catch (error) {
    // Warning: macOS answers EPERM, not ESRCH, for a group whose members are all exiting.
    if (!(error instanceof Error && 'code' in error && (error.code === 'ESRCH' || error.code === 'EPERM'))) {
      throw error
    }
  }
}
