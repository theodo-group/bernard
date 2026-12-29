import { setTimeout as sleep } from 'node:timers/promises'
import { SupervisorKind } from '@bernard/contracts/config'
import type { StepId } from '@bernard/contracts/ids'
import type { Exec } from '#cli/processes/process.ts'
import { type AwakeClock, awakeClock } from './awake-clock.ts'
import { excludeFromGit, RECORDS_EXCLUDE } from './git/exclude.ts'
import type { Meter } from './meter/meter.ts'
import { METERS } from './meter/meters.ts'
import { samplerScript } from './meter/sampler.ts'
import { CHUNK, endOf, type Polled, parseStatus, receive, type StepStatus } from './poll-result.ts'
import { quote, type Shell } from './shell.ts'
import { STARTED, type SupervisedStep, type Supervisor } from './supervisor.ts'

interface StepAt {
  step: StepId
  attempt: number
}

const POLL_INTERVAL = 2_000

export type Followed =
  | { end: 'ended'; exit: number | undefined; stderr: string }
  | { end: 'silent' }
  | { end: 'aborted' }

export interface SupervisedAttempt {
  folder: string
  supervisor: Supervisor
  start: (spec: {
    exports: Record<string, string>
    command: string
    files?: Record<string, string>
    merged: boolean
  }) => Promise<void>
  follow: (options: {
    pollMs?: number | undefined
    maxSilence: number
    signal?: AbortSignal | undefined
    onChunk: (chunk: Buffer) => void
  }) => Promise<Followed>
  stop: () => Promise<void>
}

const POLL_TIMEOUT = 30_000
const FIRST_POLL = 100
const DROP_GRACE = 5_000
const READ_TRIES = 3
const LONGEST_READ = READ_TRIES * (POLL_TIMEOUT + 1_000)

export const stepFolder = (scratch: string, at: StepAt) => `${scratch}/steps/${at.step}-${at.attempt}`

const supervisedStep = (scratch: string, at: StepAt): SupervisedStep => ({
  name: `${at.step}-${at.attempt}`,
  script: `${stepFolder(scratch, at)}/launch.sh`,
})

export const stopAttemptsBesides = (
  supervisors: readonly Supervisor[],
  { scratch, keep }: { scratch: string; keep: string[] },
) => supervisors.map((supervisor) => supervisor.stopAll(`${scratch}/steps`, keep)).join('\n')

export const stopLeftAttempts = (supervisors: readonly Supervisor[], scratch: string) =>
  stopAttemptsBesides(supervisors, { scratch, keep: [] })

const retried = async (shell: Shell, { script, what }: { script: string; what: string }): Promise<string> => {
  let last: Exec | undefined
  for (let tries = 0; tries < READ_TRIES; tries += 1) {
    if (tries > 0) {
      await sleep(tries * 1_000)
    }
    last = await shell(script, { timeout: POLL_TIMEOUT })
    if (last.code === 0) {
      return last.stdout
    }
  }
  throw new Error(`${what} cannot be read: ${last?.timedOut ? 'timed out' : last?.stderr.trim()}`)
}

export async function foundAttempt(
  shell: Shell,
  { scratch, at }: { scratch: string; at: StepAt },
): Promise<{ supervisor: SupervisorKind; ended: boolean } | undefined> {
  const folder = stepFolder(scratch, at)
  const [named = '', ended = ''] = (
    await retried(shell, {
      script: [
        `cat ${quote(`${folder}/supervisor`)} 2>/dev/null || echo`,
        `if [ -e ${quote(`${folder}/exit`)} ]; then echo ended; else echo open; fi`,
      ].join('\n'),
      what: `the step folder of ${at.step} #${at.attempt}`,
    })
  )
    .split('\n')
    .map((line) => line.trim())
  const supervisor = SupervisorKind.safeParse(named)
  return supervisor.success ? { supervisor: supervisor.data, ended: ended === 'ended' } : undefined
}

export function supervisedAttempt(
  shell: Shell,
  {
    scratch,
    at,
    supervisor,
    supervisors,
    keep = () => [],
    meters = METERS,
  }: {
    scratch: string
    at: StepAt
    supervisor: Supervisor
    supervisors: readonly Supervisor[]
    keep?: () => string[]
    meters?: readonly Meter[]
  },
): SupervisedAttempt {
  const step = supervisedStep(scratch, at)
  const folder = stepFolder(scratch, at)
  const file = (base: string) => quote(`${folder}/${base}`)
  const findStatus = [
    `if { ${supervisor.running(step)}\n}; then s=running`,
    `elif [ -e ${file('stream.jsonl')} ]; then s=ended`,
    'else s=missing; fi',
    `printf '%s\\n' "$s"`,
  ].join('\n')
  const pollScript = (offset: number) =>
    [
      findStatus,
      'if [ "$s" = running ]; then printf \'\\n\\n\'; else',
      // Warning: a probe that fails under load reads a live attempt as ended: its exit file gets a moment to appear.
      `  for _ in $(seq 20); do [ -e ${file('exit')} ] && break; sleep 0.1; done`,
      `  printf '%s\\n' "$(cat ${file('exit')} 2>/dev/null || true)"`,
      `  printf '%s\\n' "$(tail -c 500 ${file('stderr')} 2>/dev/null | base64 | tr -d '\\n')"`,
      'fi',
      `tail -c +${offset + 1} ${file('stream.jsonl')} 2>/dev/null | head -c ${CHUNK} | base64 | tr -d '\\n'`,
    ].join('\n')
  const poll = async (offset: number, signal: AbortSignal | undefined): Promise<Polled | undefined> => {
    const polled = await shell(pollScript(offset), {
      timeout: POLL_TIMEOUT,
      ...(signal !== undefined && { signal }),
    })
    const [line = '', exit = '', stderr = '', data = ''] = polled.stdout.split('\n')
    const found = polled.code === 0 ? parseStatus(line) : undefined
    return found === undefined ? undefined : { found, exit, stderr, chunk: Buffer.from(data.trim(), 'base64') }
  }
  const observe = async (
    progress: { offset: number; grew: number },
    {
      clock,
      signal,
      onChunk,
    }: { clock: AwakeClock; signal: AbortSignal | undefined; onChunk: (chunk: Buffer) => void },
  ): Promise<Followed | 'more' | undefined> => {
    const polled = await poll(progress.offset, signal)
    if (polled === undefined) {
      return undefined
    }
    receive(polled.chunk, { progress, clock, onChunk })
    // Warning: the status is read before the stream, so an attempt that had ended already left its whole stream.
    return endOf(polled) ?? (polled.chunk.length === CHUNK ? 'more' : undefined)
  }
  let heldShell: AbortController | undefined

  const runningWithin = async (ms: number): Promise<boolean> => {
    const clock = awakeClock({ longestGap: LONGEST_READ + FIRST_POLL })
    const deadline = clock.now() + ms
    for (;;) {
      if ((await status().catch(() => 'missing')) === 'running') {
        return true
      }
      if (clock.now() >= deadline) {
        return false
      }
      await pauseFor(FIRST_POLL, undefined)
    }
  }

  const status = async (): Promise<StepStatus> => {
    const line = (await retried(shell, { script: findStatus, what: `the attempt ${step.name}` })).trim()
    const found = parseStatus(line)
    if (found === undefined) {
      throw new Error(`the attempt ${step.name} cannot be read: ${line}`)
    }
    return found
  }

  const stop = async () => {
    await shell(supervisor.stop(step), { timeout: POLL_TIMEOUT })
    heldShell?.abort()
  }

  const startHeld = (script: string) =>
    new Promise<void>((resolve, reject) => {
      heldShell = new AbortController()
      let output = ''
      const timer = setTimeout(() => {
        heldShell?.abort()
        reject(new Error(`the attempt ${step.name} did not start: timed out`))
      }, POLL_TIMEOUT)
      shell(script, {
        signal: heldShell.signal,
        onOutput: (chunk) => {
          output += chunk
          if (output.includes(`${STARTED}\n`)) {
            clearTimeout(timer)
            resolve()
          }
        },
      })
        .then((ended) => {
          clearTimeout(timer)
          reject(new Error(`the attempt ${step.name} did not start: ${ended.stderr.trim() || `exit ${ended.code}`}`))
        })
        .catch((error: unknown) => {
          clearTimeout(timer)
          reject(error)
        })
    })

  return {
    folder,
    supervisor,
    stop,

    async start({ exports, command, files = {}, merged }) {
      const env = Object.entries(exports).map(([variable, value]) => `export ${variable}=${quote(value)}`)
      const meter = `bash ${file('meter.sh')} "$$" "$attempt" ${quote(folder)}`
      const launch = [
        `. ${file('env')}`,
        `rm -f ${file('env')}`,
        // Warning: the variable marks the attempt's processes, where another working copy may run the same step.
        `attempt=${quote(step.name)}-$$`,
        `${meter} </dev/null >/dev/null 2>&1 &`,
        'meter=$!',
        `( export BERNARD_ATTEMPT="$attempt"; ${command} ) </dev/null > ${file('stream.jsonl')} ${merged ? '2>&1' : `2> ${file('stderr')}`}`,
        'code=$?',
        `times > ${file('usage.cpu.tmp')} 2>/dev/null`,
        'kill "$meter" 2>/dev/null; wait "$meter" 2>/dev/null',
        `${meter} once </dev/null >/dev/null 2>&1`,
        `mv -f ${file('usage.cpu.tmp')} ${file('usage.cpu')} 2>/dev/null`,
        `printf '%s\\n' "$code" > ${file('exit.tmp')} && mv -f ${file('exit.tmp')} ${file('exit')}`,
      ]
      const script = [
        'set -euo pipefail',
        `{ ${supervisor.probe}; } || { echo ${quote(`${supervisor.package ?? supervisor.kind} is not installed in the working copy`)} >&2; exit 127; }`,
        stopAttemptsBesides(supervisors, { scratch, keep: keep() }),
        `mkdir -p ${quote(folder)}`,
        // Warning: a project that does not ignore the scratch folder would see a step folder as a change, out of every write scope.
        ...excludeFromGit(`/${scratch}/steps/`),
        ...excludeFromGit(RECORDS_EXCLUDE),
        `find ${quote(folder)} -mindepth 1 -maxdepth 1 ! -name checkpoint -exec rm -rf {} +`,
        `(umask 077; printf '%s\\n' ${quote(env.join('\n'))} > ${file('env')})`,
        ...Object.entries(files).map(([name, content]) => `printf '%s' ${quote(content)} > ${file(name)}`),
        `printf '%s\\n' ${quote(launch.join('\n'))} > ${file('launch.sh')}`,
        `printf '%s\\n' ${quote(samplerScript(meters))} > ${file('meter.sh')}`,
        `: > ${file('stream.jsonl')}`,
        `printf '%s\\n' ${quote(supervisor.kind)} > ${file('supervisor')}`,
        supervisor.start(step),
      ].join('\n')
      if (supervisor.held) {
        await startHeld(script)
        return
      }
      const started = await shell(script, { timeout: POLL_TIMEOUT })
      // Warning: a dropped connection may have started the attempt all the same.
      if (started.code !== 0 && !(await runningWithin(DROP_GRACE))) {
        throw new Error(
          `the attempt ${step.name} did not start: ${started.timedOut ? 'timed out' : started.stderr.trim() || `exit ${started.code}`}`,
        )
      }
    },

    async follow({ pollMs = POLL_INTERVAL, maxSilence, signal, onChunk }) {
      const clock = awakeClock({ longestGap: POLL_TIMEOUT + pollMs })
      const progress = { offset: 0, grew: clock.now() }
      let pause = Math.min(FIRST_POLL, pollMs)
      for (;;) {
        if (signal?.aborted === true) {
          return { end: 'aborted' }
        }
        const seen = await observe(progress, { clock, signal, onChunk })
        if (seen === 'more') {
          continue
        }
        if (seen !== undefined) {
          return seen
        }
        if (clock.now() - progress.grew >= maxSilence) {
          return { end: 'silent' }
        }
        await pauseFor(pause, signal)
        pause = Math.min(pause * 2, pollMs)
      }
    },
  }
}

function pauseFor(ms: number, signal: AbortSignal | undefined): Promise<void> {
  return sleep(ms, undefined, signal === undefined ? {} : { signal }).catch(() => undefined)
}
