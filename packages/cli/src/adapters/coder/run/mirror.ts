import { type ChildProcess, type SpawnOptions, spawn } from 'node:child_process'
import { mkdir } from 'node:fs/promises'
import { constants } from 'node:os'
import { relative } from 'node:path'
import type { Readable, Writable } from 'node:stream'
import { stoppable } from '#cli/processes/process.ts'
import type { MirrorRuns } from '#cli/runners/run-mirror.ts'
import { quote } from '#cli/runners/shell.ts'
import { runsDir } from '#cli/telemetry.ts'
import { agentFix, SHUT_DOWN } from '../agent.ts'
import { failure } from '../cli.ts'
import { listed } from '../list.ts'
import { isFeatureWorkspace } from '../workspace-name.ts'

const PASS_TIMEOUT = 60_000
const KILL_GRACE = 5_000

export function createCoderRunMirror(): MirrorRuns {
  const since = new Map<string, string>()
  return async (config, { root, env, into, signal, timeout = PASS_TIMEOUT, killGrace = KILL_GRACE }) => {
    const runner = config.adapters.runner
    // Warning: on a local server, a direct connection from macOS into the Docker containers stalls coder ssh for
    // tens of seconds before it connects; the server's relay, on the same machine, does not.
    const coderEnv =
      runner?.type === 'coder' && runner.local ? { ...env, CODER_DISABLE_DIRECT_CONNECTIONS: 'true' } : env
    const folder = `~/work/${quote(relative(root, runsDir(config, root)))}`
    // Warning: a workspace this pass does not copy, or fails to, is copied whole by the next one.
    const last = new Map(since)
    since.clear()
    const features = [...(await listed(coderEnv))].filter(
      ([name, { status }]) => isFeatureWorkspace(name) && status === 'running',
    )
    await mkdir(into, { recursive: true })
    const outcomes = await Promise.allSettled(
      features.map(async ([name, { agent }]): Promise<{ failure: string | undefined } | undefined> => {
        if (agent?.status === 'connected' && agent.lifecycle === 'ready') {
          const copied = await copy(name, {
            remote: remoteScript(folder, last.get(name)),
            into,
            env: coderEnv,
            signal,
            timeout,
            killGrace,
          })
          if (copied.failure === undefined && copied.since !== undefined) {
            since.set(name, copied.since)
          }
          return { failure: copied.failure }
        }
        const failure = unreachable(name, agent)
        return failure === undefined ? undefined : { failure }
      }),
    )
    return new Map(
      features.flatMap(([name], index): [string, string | undefined][] => {
        const outcome = outcomes[index]
        if (outcome?.status === 'fulfilled') {
          return outcome.value === undefined ? [] : [[name, outcome.value.failure]]
        }
        const reason: unknown = outcome?.reason
        return [
          [
            name,
            `workspace ${name}'s runs were not copied: ${reason instanceof Error ? reason.message : String(reason)}`,
          ],
        ]
      }),
    )
  }
}

const DATE = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/
const DATE_LINE_MAX = 64

// Warning: the workspace's date leads the archive, taken on its own clock before find runs, so a file that changes
// during the pass is sent again by the next one. `TZ=UTC` on both sides, as find reads the date in local time.
function remoteScript(folder: string, since: string | undefined): string {
  const newer = since === undefined ? '' : ` -newerct ${quote(since)}`
  return [
    "export TZ=UTC; date '+%Y-%m-%d %H:%M:%S' || exit",
    `cd ${folder} 2>/dev/null || exec tar -cf - -T /dev/null`,
    'list=$(mktemp) || exit',
    `trap 'rm -f "$list"' EXIT`,
    // Warning: a pipe from find into tar would lose find's exit code. A `*.tmp` is renamed as it is written: listed,
    // it would vanish before tar reads it, and find ignores one that vanishes while it walks.
    // Warning: `-depth` lists a folder after its files: bsdtar, which extracts on macOS, sets the time of a folder that
    // already exists as it reads its entry, and each file written after it would move that time to now.
    `find . -depth -ignore_readdir_race ! -name '*.tmp'${newer} > "$list" || exit`,
    // Warning: GNU tar exits 1 on a file that grew while it read it, as a live run's trace does: the copy still
    // holds what was there, and the next pass catches up.
    'tar --no-recursion -cf - -T "$list" || [ $? -eq 1 ]',
  ].join('; ')
}

const STARTING = ['created', 'starting']

function unreachable(name: string, agent: { status: string; lifecycle: string } | undefined): string | undefined {
  const fix = `its runs are not copied: ${agentFix(name)}`
  if (agent === undefined) {
    return `workspace ${name} has no agent, ${fix}`
  }
  if (SHUT_DOWN.includes(agent.lifecycle)) {
    return `workspace ${name}'s agent is ${agent.lifecycle}, ${fix}`
  }
  if (agent.status === 'connecting' || (agent.status === 'connected' && STARTING.includes(agent.lifecycle))) {
    return undefined
  }
  return `workspace ${name}'s agent is ${agent.status === 'connected' ? agent.lifecycle : agent.status}, ${fix}`
}

interface Child {
  process: ChildProcess
  closed: Promise<{ code: number; stderr: string }>
  stop: () => void
}

function started(
  { command, args, ...options }: SpawnOptions & { command: string; args: string[] },
  killGrace: number,
): Child {
  const process = spawn(command, args, { ...options, windowsHide: true })
  const { stop, settle } = stoppable(process, { killGrace })
  let stderr = ''
  process.stderr?.setEncoding('utf8').on('data', (chunk: string) => {
    stderr += chunk
  })
  const closed = new Promise<{ code: number; stderr: string }>((resolve) => {
    process.on('error', (error) => {
      settle()
      resolve({ code: 1, stderr: error.message })
    })
    process.on('close', (code) => {
      settle()
      resolve({ code: code ?? 1, stderr })
    })
  })
  return { process, closed, stop }
}

async function copy(
  name: string,
  {
    remote,
    into,
    env,
    signal,
    timeout,
    killGrace,
  }: {
    remote: string
    into: string
    env: Record<string, string | undefined>
    signal: AbortSignal
    timeout: number
    killGrace: number
  },
): Promise<{ failure: string } | { failure: undefined; since: string | undefined }> {
  const ssh = started(
    { command: 'coder', args: ['ssh', name, '--wait=yes', '--', remote], stdio: ['ignore', 'pipe', 'pipe'], env },
    killGrace,
  )
  const tar = started(
    { command: 'tar', args: ['-C', into, '-xf', '-'], stdio: ['pipe', 'ignore', 'pipe'], env },
    killGrace,
  )
  const stopBoth = () => {
    ssh.stop()
    tar.stop()
  }
  // Warning: a tar that exits without reading its input raises EPIPE; its exit code still reports the outcome.
  tar.process.stdin?.on('error', () => {})
  const pipe =
    ssh.process.stdout !== null && tar.process.stdin !== null
      ? pipeAfterDateLine(ssh.process.stdout, tar.process.stdin)
      : { since: Promise.resolve(undefined), detach: () => {} }
  let timedOut = false
  const timer = setTimeout(() => {
    timedOut = true
    stopBoth()
  }, timeout)
  if (signal.aborted) {
    stopBoth()
  }
  signal.addEventListener('abort', stopBoth, { once: true })
  // Warning: each side stops the other when it fails, and the stopped one fails in turn, as tar does of the empty or
  // cut stream a failed coder side leaves: the first side to fail names the cause.
  let tarFailedFirst = false
  void ssh.closed.then(({ code }) => {
    if (code !== 0) {
      tar.stop()
    }
  })
  // Warning: bsdtar stops reading at the end-of-archive marker, before the padding GNU tar writes after it, and
  // `coder ssh` would then block on a copy that succeeded: the rest of the stream is drained.
  void tar.closed.then(({ code }) => {
    // Warning: tar can close before the close event of an ssh that already failed: that ssh names the cause. An ssh
    // whose stream ended is exiting, even with no exit code yet: it is left to exit, as stopping it would hide its own.
    const streamEnded = ssh.process.stdout?.readableEnded === true
    pipe.detach()
    ssh.process.stdout?.unpipe().resume()
    if (code !== 0 && !streamEnded) {
      tarFailedFirst = ssh.process.exitCode === null
      ssh.stop()
    }
  })
  const [sshResult, tarResult, since] = await Promise.all([ssh.closed, tar.closed, pipe.since])
  const failed = [tarFailedFirst ? tarResult : sshResult, tarResult].find(({ code }) => code !== 0)
  clearTimeout(timer)
  signal.removeEventListener('abort', stopBoth)
  if (timedOut) {
    return { failure: `workspace ${name} did not answer within ${timeout / 1000} s` }
  }
  if (signal.aborted) {
    return { failure: `workspace ${name}'s runs were not copied: the viewer stopped` }
  }
  if (failed !== undefined) {
    return {
      failure: `workspace ${name}'s runs were not copied: ${failure(failed.stderr) || ended(failed.code)}`,
    }
  }
  return { failure: undefined, since }
}

// Warning: what does not start with a date line goes to tar untouched, so tar names what is wrong with it.
function pipeAfterDateLine(
  stdout: Readable,
  stdin: Writable,
): { since: Promise<string | undefined>; detach: () => void } {
  let head = Buffer.alloc(0)
  const { promise: since, resolve } = Promise.withResolvers<string | undefined>()
  const detach = () => {
    stdout.off('data', read)
    stdout.off('end', onEnd)
    resolve(undefined)
  }
  const read = (chunk: Buffer) => {
    head = Buffer.concat([head, chunk])
    const end = head.indexOf('\n')
    if (end === -1 && head.length <= DATE_LINE_MAX) {
      return
    }
    const line = end === -1 ? '' : head.subarray(0, end).toString('utf8')
    const dated = DATE.test(line)
    resolve(dated ? line : undefined)
    detach()
    stdin.write(dated ? head.subarray(end + 1) : head)
    stdout.pipe(stdin)
  }
  const onEnd = () => {
    detach()
    stdin.end(head)
  }
  stdout.on('data', read)
  stdout.once('end', onEnd)
  return { since, detach }
}

function ended(code: number): string {
  const signal = Object.entries(constants.signals).find(([, number]) => number === code - 128)?.[0]
  return `the copy exited with code ${code}${signal ? ` (${signal})` : ''}`
}
