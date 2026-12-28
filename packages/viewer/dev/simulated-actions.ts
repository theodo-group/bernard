import { setTimeout as sleep } from 'node:timers/promises'
import { FeatureName } from '@bernard/contracts/ids'
import type { ActionResult, Actions, Launch, LaunchedRun } from '#viewer/shared/actions.ts'
import type { LaunchEnding } from './launch-endings.ts'

const CHECKS_MS = 2_500
const SPAWNING_MS = 1_500
const BOOTING_MS = 9_000
const STARTED_KEPT_MS = 60_000
const PID = 4242

const LOG = [
  'Claude Code sessions use CLAUDE_CODE_OAUTH_TOKEN',
  'workspace: create',
  'workspace: wait for the agent',
  'git: fetch origin main',
  'git: create the feature branch',
  'pnpm install --frozen-lockfile',
  'records: none, the run starts from the first step',
]
const FAILURE = '✗ pnpm install --frozen-lockfile failed with exit code 1: the lockfile is out of date'

interface Simulated {
  id: string
  command: Launch['command']
  feature: FeatureName
  ending: LaunchEnding
  checkingAt: number
  spawningAt?: number
}

const iso = (time: number) => new Date(time).toISOString()

function refusalOf(
  ending: LaunchEnding,
  {
    command,
    feature,
    fresh,
    attached,
  }: { command: Launch['command']; feature: string; fresh: boolean; attached: boolean },
): ActionResult | undefined {
  if (ending === 'refused') {
    return { refused: 'GH_TOKEN is rejected by the tracker: run `gh auth login`', why: 'refused' }
  }
  if (ending === 'driven') {
    return { refused: `feature ${feature} is driven by process ${PID}`, why: 'driven' }
  }
  if (ending === 'recorded' && command === 'run' && !fresh) {
    return { refused: `feature ${feature} has a record: resume it, or start it again from scratch`, why: 'recorded' }
  }
  if (ending === 'stranded' && command === 'resume' && !attached) {
    return {
      refused: 'ticket 02: implement #1 may still run in a tmux session, and tmux is not installed here',
      why: 'stranded',
      install: 'brew install tmux',
    }
  }
  return undefined
}

function launchAt(now: number, { one, runs }: { one: Simulated; runs: LaunchedRun[] }): Launch {
  const { id, command, feature, ending, checkingAt, spawningAt } = one
  const base = { id, command, feature }
  if (spawningAt === undefined) {
    return { ...base, state: 'checking', at: { checking: iso(checkingAt) }, log: [] }
  }
  const at = { checking: iso(checkingAt), spawning: iso(spawningAt) }
  const bootingAt = spawningAt + SPAWNING_MS
  if (now < bootingAt) {
    return { ...base, state: 'spawning', at, log: [] }
  }
  const booting = { ...at, booting: iso(bootingAt) }
  const endAt = bootingAt + BOOTING_MS
  if (now < endAt || ending === 'booting') {
    const written = Math.ceil(((now - bootingAt) / BOOTING_MS) * LOG.length)
    return { ...base, state: 'booting', at: booting, pid: PID, log: LOG.slice(0, written) }
  }
  if (ending === 'failed') {
    return {
      ...base,
      state: 'failed',
      at: { ...booting, failed: iso(endAt) },
      pid: PID,
      code: 1,
      log: [...LOG, FAILURE],
    }
  }
  const run = runs.find((listed) => listed.feature === feature)?.id
  return { ...base, state: 'started', at: { ...booting, started: iso(endAt) }, pid: PID, run, log: LOG }
}

/**
 * The actions of the development server: each launch goes through the states of a real one on a clock, to the ending
 * picked in the dev bar, and starts no process. A launch that starts leads to the latest run of its feature, if any.
 */
export function simulatedActions({
  ending,
  now = Date.now,
  wait = sleep,
}: {
  ending: () => LaunchEnding
  now?: () => number
  wait?: (ms: number) => Promise<unknown>
}): Actions {
  const launches = new Map<string, Simulated>()

  const start = async (
    { launch: id, feature }: { launch: string; feature: FeatureName },
    { command, fresh, attached }: { command: Launch['command']; fresh: boolean; attached: boolean },
  ): Promise<ActionResult> => {
    const picked = ending()
    const one: Simulated = { id, command, feature, ending: picked, checkingAt: now() }
    launches.set(id, one)
    await wait(CHECKS_MS)
    const refusal = refusalOf(picked, { command, feature, fresh, attached })
    if (refusal !== undefined) {
      launches.delete(id)
      return refusal
    }
    one.spawningAt = now()
    return { started: feature }
  }

  return {
    pipelines: { names: ['feature', 'bugfix', 'optimise'], defaultPipeline: 'feature', generated: ['optimise'] },
    run: ({ feature, pipeline = 'feature', ...request }) =>
      start(
        { ...request, feature: feature ?? FeatureName.parse(`${pipeline}-${iso(now()).slice(0, 10)}`) },
        { command: 'run', fresh: request.fresh, attached: false },
      ),
    resume: (request) =>
      start(request, { command: 'resume', fresh: false, attached: request.restartAttached === true }),
    stop: async () => ({ refused: '`pnpm dev` simulates the launches: it stops no run', why: 'idle' }),
    launches: (runs) => {
      const listed = [...launches.values()].map((one) => launchAt(now(), { one, runs }))
      for (const { id, at } of listed) {
        if (at.started !== undefined && now() - Date.parse(at.started) > STARTED_KEPT_MS) {
          launches.delete(id)
        }
      }
      return listed.filter(({ id }) => launches.has(id))
    },
    dismiss: (id) => {
      launches.delete(id)
    },
    driven: async () => [],
  }
}
