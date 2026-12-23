import { type ChildProcess, execFileSync, spawn } from 'node:child_process'
import { constants } from 'node:os'
import { type CommandHost, killTree, localHost } from './processes.ts'

export interface Exec {
  code: number
  stdout: string
  stderr: string
  timedOut: boolean
}

export interface ExecOptions {
  stdin?: string
  /** The folder the command runs in. Default: the process's. */
  cwd?: string
  /** Each chunk of stdout and stderr, as it comes. */
  onOutput?: (chunk: string) => void
  /** Hands the terminal to the command, for one that prompts. */
  inherit?: boolean
  /** Kills the command after this many milliseconds. */
  timeout?: number
  /** Milliseconds a stopped command has to exit on SIGTERM before it gets SIGKILL. Default: 5 s. */
  killGrace?: number
  env?: Record<string, string | undefined>
  signal?: AbortSignal
}

export function stoppable(
  child: ChildProcess,
  { killGrace, host = localHost }: { killGrace: number; host?: CommandHost },
): { stop: () => void; settle: () => void } {
  let killer: NodeJS.Timeout | undefined
  return {
    // Warning: a child may ignore SIGTERM, as a hung `coder ssh` did, and would then hold the run forever.
    // Warning: an exited child's pid may be reused, so its tree is never killed.
    // Warning: a stopped command's own children, such as the `coder ssh` of a `bash -c` pipeline, would outlive it:
    // they are signaled too, from the tree taken when it is stopped, since they leave it once their parent is gone.
    stop: () => {
      const gone = child.exitCode !== null || child.signalCode !== null
      const platformKilled = child.pid !== undefined && !gone && killTreeQuietly(child.pid, host)
      const tree = child.pid === undefined || gone || platformKilled ? [] : descendants(child.pid)
      child.kill()
      signalAll(tree, 'SIGTERM')
      killer ??= setTimeout(() => {
        if (child.exitCode === null && child.signalCode === null) {
          child.kill('SIGKILL')
        }
        signalAll(tree, 'SIGKILL')
      }, killGrace)
    },
    settle: () => clearTimeout(killer),
  }
}

export function exec(
  command: string,
  {
    args,
    stdin = '',
    cwd,
    onOutput,
    inherit = false,
    timeout,
    killGrace = 5_000,
    env,
    signal,
  }: ExecOptions & { args: string[] },
): Promise<Exec> {
  return new Promise((resolve, reject) => {
    if (inherit) {
      const child = spawn(command, args, { stdio: 'inherit', cwd, env })
      child.on('error', reject)
      child.on('close', (code) => resolve({ code: code ?? 1, stdout: '', stderr: '', timedOut: false }))
      return
    }
    const child = spawn(command, args, { stdio: ['pipe', 'pipe', 'pipe'], cwd, env, windowsHide: true })
    let timedOut = false
    let stopped = false
    const stopper = stoppable(child, { killGrace })
    const stop = () => {
      stopped = true
      stopper.stop()
    }
    const timer =
      timeout === undefined
        ? undefined
        : setTimeout(() => {
            timedOut = true
            stop()
          }, timeout)
    if (signal?.aborted) {
      stop()
    }
    signal?.addEventListener('abort', stop, { once: true })
    let stdout = ''
    let stderr = ''
    child.stdout.setEncoding('utf8').on('data', (chunk: string) => {
      stdout += chunk
      onOutput?.(chunk)
    })
    child.stderr.setEncoding('utf8').on('data', (chunk: string) => {
      stderr += chunk
      onOutput?.(chunk)
    })
    // Warning: a child that exits without reading stdin raises EPIPE; its exit code still reports the outcome.
    child.stdin.on('error', () => {})
    child.on('error', reject)
    // Warning: a stopped command's own children, such as a session's tool calls, may hold its output open, and would
    // then hold the run until they end: once the command is gone, its output is closed.
    child.on('exit', () => {
      if (stopped) {
        child.stdout.destroy()
        child.stderr.destroy()
      }
    })
    child.on('close', (code, signalName) => {
      clearTimeout(timer)
      stopper.settle()
      signal?.removeEventListener('abort', stop)
      resolve({
        code: code ?? (signalName ? 128 + constants.signals[signalName] : 1),
        stdout,
        stderr,
        timedOut,
      })
    })
    child.stdin.end(stdin)
  })
}

// Warning: a platform that kills a whole tree at once, as Windows does with taskkill, leaves no descendants to signal;
// a failed taskkill leaves the child to `child.kill()`, as stopping must not throw from a timer or an abort.
function killTreeQuietly(pid: number, host: CommandHost): boolean {
  try {
    return killTree(pid, host) !== 'unsupported'
  } catch {
    return true
  }
}

function descendants(pid: number): number[] {
  let table: string
  try {
    table = execFileSync('ps', ['-A', '-o', 'pid=', '-o', 'ppid='], { encoding: 'utf8' })
  } catch {
    return []
  }
  const children = new Map<number, number[]>()
  for (const line of table.split('\n')) {
    const [child, parent] = line.trim().split(/\s+/).map(Number)
    if (child && parent) {
      children.set(parent, [...(children.get(parent) ?? []), child])
    }
  }
  const found: number[] = []
  const visit = (parent: number) => {
    for (const child of children.get(parent) ?? []) {
      found.push(child)
      visit(child)
    }
  }
  visit(pid)
  return found
}

function signalAll(pids: number[], signal: NodeJS.Signals): void {
  for (const pid of pids) {
    try {
      process.kill(pid, signal)
    } catch {}
  }
}
