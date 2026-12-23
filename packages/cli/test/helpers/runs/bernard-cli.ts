import { type ChildProcessByStdio, spawn } from 'node:child_process'
import type { Readable } from 'node:stream'
import { fileURLToPath } from 'node:url'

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
}

export interface BernardCli {
  bernard: (args: string[], env?: Record<string, string>) => Promise<Finished>
  start: (args: string[], env?: Record<string, string>) => Started
  crash: (started: Started) => Promise<void>
  stopAll: () => Promise<void>
}

export function bernardCli(cwd: string, env: Record<string, string>): BernardCli {
  const all = new Set<Started>()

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
    const closed = new Promise<{ code: number | null; signal: NodeJS.Signals | null }>((resolve) =>
      child.once('close', (code, signal) => resolve({ code, signal })),
    )
    let ended = false
    void closed.then(() => {
      ended = true
    })
    const until = async (
      done: () => boolean | Promise<boolean>,
      { what, timeout }: { what: string; timeout: number },
    ) => {
      const deadline = Date.now() + timeout
      while (!(await done())) {
        if (ended) {
          throw new Error(`bernard ${args.join(' ')} ended before ${what}:\n${output}`)
        }
        if (Date.now() > deadline) {
          throw new Error(`bernard ${args.join(' ')} did not reach ${what} within ${timeout} ms:\n${output}`)
        }
        await new Promise((resolve) => setTimeout(resolve, 100))
      }
    }
    const started = { child, output: () => output, closed, until }
    all.add(started)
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
    await started.closed
  }

  return {
    bernard,
    start,
    crash,
    stopAll: async () => {
      await Promise.all([...all].map(crash))
    },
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
