import { existsSync, readFileSync } from 'node:fs'
import type { FeatureName } from '@bernard/contracts/ids'
import type { Launch, LaunchedRun, LaunchState } from '@bernard/viewer/shared/actions'

const LOG_LINES = 50
const STARTED_KEPT_MS = 60_000
const NOT_SPAWNED: LaunchState[] = ['checking', 'queued', 'hosting']

interface Tracked {
  launch: Omit<Launch, 'log'>
  asked: FeatureName
  log?: { path: string; earlier: string }
  output?: string
  ended?: number
  settled?: number
}

const linesOf = (text: string) => text.trimEnd().split('\n').filter(Boolean).slice(-LOG_LINES)

const contentOf = (path: string) => (existsSync(path) ? readFileSync(path, 'utf8') : '')

// Warning: the progress log is the feature's, not the launch's: as the process starts, it holds an earlier launch's
// output, which a Coder mirror may still be copying the rest of. While the file goes on with that output, it shows none.
function tail(log: Tracked['log']): string[] {
  if (log === undefined) {
    return []
  }
  const content = contentOf(log.path)
  return log.earlier !== '' && content.startsWith(log.earlier) ? [] : linesOf(content)
}

export interface LaunchSteps {
  queued: (place: NonNullable<Launch['place']>) => void
  unqueued: () => void
  spawning: (feature: FeatureName, log: string) => void
  booting: (pid: number | undefined, ended: Promise<number>) => void
  failed: (code: number, output: string) => void
  forget: () => void
}

export function createLaunches(now: () => Date = () => new Date()) {
  const launches = new Map<string, Tracked>()

  const enter = (tracked: Tracked, { state, at = now().toISOString() }: { state: LaunchState; at?: string }) => {
    tracked.launch = { ...tracked.launch, state, at: { ...tracked.launch.at, [state]: at } }
  }

  const settleBooting = (tracked: Tracked, runs: LaunchedRun[]) => {
    const { launch } = tracked
    const run =
      launch.pid === undefined
        ? undefined
        : runs.find(({ feature, pid }) => feature === launch.feature && pid === launch.pid)
    if (run !== undefined) {
      tracked.launch.run = run.id
      tracked.settled = now().getTime()
      enter(tracked, { state: 'started', at: run.startedAt })
    } else if (tracked.ended !== undefined) {
      tracked.launch.code = tracked.ended
      enter(tracked, { state: 'failed' })
    }
  }

  const begin = (
    id: string,
    { command, feature }: { command: Launch['command']; feature: FeatureName },
  ): LaunchSteps => {
    for (const [earlierId, { launch: earlier, asked }] of launches) {
      if ((earlier.feature === feature || asked === feature) && earlier.state === 'failed') {
        launches.delete(earlierId)
      }
    }
    const tracked: Tracked = {
      asked: feature,
      launch: { id, command, feature, state: 'checking', at: { checking: now().toISOString() } },
    }
    launches.set(id, tracked)
    return {
      queued: (place) => {
        tracked.launch.place = place
        if (tracked.launch.state !== 'queued') {
          enter(tracked, { state: 'queued' })
        }
      },
      unqueued: () => {
        if (tracked.launch.state === 'queued') {
          delete tracked.launch.place
          enter(tracked, { state: 'hosting' })
        }
      },
      spawning: (checked, log) => {
        tracked.launch.feature = checked
        tracked.log = { path: log, earlier: contentOf(log) }
        enter(tracked, { state: 'spawning' })
      },
      booting: (pid, ended) => {
        tracked.launch.pid = pid
        void ended.then((code) => {
          tracked.ended = code
        })
        enter(tracked, { state: 'booting' })
      },
      failed: (code, output) => {
        tracked.launch.code = code
        tracked.output = output
        enter(tracked, { state: 'failed' })
      },
      forget: () => {
        launches.delete(id)
      },
    }
  }

  const list = (runs: LaunchedRun[]): Launch[] => {
    const listed: Launch[] = []
    for (const [id, tracked] of launches) {
      const { launch } = tracked
      if (launch.state === 'booting') {
        settleBooting(tracked, runs)
      }
      if (tracked.settled !== undefined && now().getTime() - tracked.settled > STARTED_KEPT_MS) {
        launches.delete(id)
        continue
      }
      listed.push({
        ...tracked.launch,
        log: tracked.output !== undefined ? linesOf(tracked.output) : tail(tracked.log),
      })
    }
    return listed
  }

  const dismiss = (id: string) => {
    if (launches.get(id)?.launch.state === 'failed') {
      launches.delete(id)
    }
  }

  const notSpawned = (): string[] =>
    [...launches.values()]
      .filter(({ launch }) => NOT_SPAWNED.includes(launch.state))
      .map(({ launch }) => launch.feature)

  return { begin, list, dismiss, notSpawned }
}
