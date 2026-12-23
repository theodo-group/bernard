import { type ChildProcess, type SpawnOptions, spawn } from 'node:child_process'
import { mkdir } from 'node:fs/promises'
import { constants } from 'node:os'
import { relative } from 'node:path'
import { stoppable } from '#cli/process.ts'
import type { MirrorRuns } from '#cli/runners/run-mirror.ts'
import { quote } from '#cli/runners/shell.ts'
import { runsDir } from '#cli/telemetry.ts'
import { agentFix, SHUT_DOWN } from '../agent.ts'
import { failure } from '../cli.ts'
import { listed } from '../list.ts'

export const PASS_TIMEOUT = 60_000
const KILL_GRACE = 5_000

export const mirrorCoderRuns: MirrorRuns = async (
  config,
  { root, env, into, signal, timeout = PASS_TIMEOUT, killGrace = KILL_GRACE },
) => {
  const runner = config.adapters.runner
  // Warning: on a local server, a direct connection from macOS into the Docker containers stalls coder ssh for
  // tens of seconds before it connects; the server's relay, on the same machine, does not.
  const coderEnv = runner?.type === 'coder' && runner.local ? { ...env, CODER_DISABLE_DIRECT_CONNECTIONS: 'true' } : env
  const folder = `~/work/${quote(relative(root, runsDir(config, root)))}`
  // Warning: GNU tar exits 1 on a file that grew while it read it, as a live run's trace does: the copy still
  // holds what was there, and the next pass catches up.
  const remote = `cd ${folder} 2>/dev/null || exec tar -cf - -T /dev/null; tar -cf - . || [ $? -eq 1 ]`
  const features = [...(await listed(coderEnv))].filter(
    ([name, { status }]) => name.endsWith('-plan') && status === 'running',
  )
  await mkdir(into, { recursive: true })
  const outcomes = await Promise.allSettled(
    features.map(async ([name, { agent }]): Promise<{ failure: string | undefined } | undefined> => {
      if (agent?.status === 'connected' && agent.lifecycle === 'ready') {
        return { failure: await copy(name, { remote, into, env: coderEnv, signal, timeout, killGrace }) }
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
): Promise<string | undefined> {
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
  if (ssh.process.stdout !== null && tar.process.stdin !== null) {
    ssh.process.stdout.pipe(tar.process.stdin)
  }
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
    ssh.process.stdout?.unpipe().resume()
    if (code !== 0 && !streamEnded) {
      tarFailedFirst = ssh.process.exitCode === null
      ssh.stop()
    }
  })
  const [sshResult, tarResult] = await Promise.all([ssh.closed, tar.closed])
  const failed = [tarFailedFirst ? tarResult : sshResult, tarResult].find(({ code }) => code !== 0)
  clearTimeout(timer)
  signal.removeEventListener('abort', stopBoth)
  if (timedOut) {
    return `workspace ${name} did not answer within ${timeout / 1000} s`
  }
  if (signal.aborted) {
    return `workspace ${name}'s runs were not copied: the viewer stopped`
  }
  if (failed !== undefined) {
    return `workspace ${name}'s runs were not copied: ${failure(failed.stderr) || ended(failed.code)}`
  }
  return undefined
}

function ended(code: number): string {
  const signal = Object.entries(constants.signals).find(([, number]) => number === code - 128)?.[0]
  return `the copy exited with code ${code}${signal ? ` (${signal})` : ''}`
}
