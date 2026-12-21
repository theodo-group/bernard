import { TicketId } from '@bernard/contracts/ids'
import { CALL_SEPARATOR } from '@bernard/contracts/segment-call'
import { StepNotFoundError, type StepRunner, type WorkingCopy } from '@bernard/orchestrator/ports'
import { parseRecord, type RecordLine, type RecordOwner } from '@bernard/orchestrator/record/layout'
import { type Records, ticketsOf } from '@bernard/orchestrator/records'
import {
  type CommandRequest,
  isCommandRequest,
  type SkillRequest,
  type StepOutcome,
  type StepRun,
} from '@bernard/orchestrator/step/step'
import { id } from '#testing/ids.ts'
import { anOutcome } from '#testing/step.ts'

export type Scripted = Partial<StepOutcome> | Error | 'hang'

export type ScriptedRejoin = Scripted | 'missing'

/**
 * A runner that passes every step, except the outcomes scripted per `step` or `ticket:step`, where `step` is the step
 * id or, for a step a segment call expanded, the part of it after the last `--`; `hang` never settles. A command step is passed and kept in `commands`, not in `calls`.
 * Given `rejoin`, it rejoins a step a stopped run started as scripted the same way, and passes it when nothing is scripted.
 */
const keysOf = (step: string) => [step, step.slice(step.lastIndexOf(CALL_SEPARATOR) + CALL_SEPARATOR.length)]

export function fakeRunner(
  given: Record<string, Scripted[]> = {},
  options: { rejoin?: Record<string, ScriptedRejoin[]> } = {},
) {
  const script = structuredClone(given)
  const rejoinScript = structuredClone(options.rejoin)
  const calls: SkillRequest[] = []
  const commands: CommandRequest[] = []
  const rejoined: SkillRequest[] = []
  const play = (next: ScriptedRejoin | undefined): Promise<StepRun> => {
    if (next === 'hang') {
      return new Promise(() => {})
    }
    if (next === 'missing') {
      return Promise.reject(new StepNotFoundError('no session runs the step'))
    }
    if (next instanceof Error) {
      return Promise.reject(next)
    }
    return Promise.resolve({ outcome: anOutcome(next) })
  }
  const nextOf = <T>(scripted: Record<string, T[]>, request: SkillRequest | CommandRequest) => {
    for (const key of keysOf(request.step)) {
      const next = (request.ticket && scripted[`${request.ticket}:${key}`]?.shift()) || scripted[key]?.shift()
      if (next !== undefined) {
        return next
      }
    }
    return undefined
  }
  const runner: StepRunner = {
    run: (request) => {
      if (isCommandRequest(request)) {
        commands.push(request)
      } else {
        calls.push(request)
      }
      return play(nextOf(script, request))
    },
    ...(rejoinScript !== undefined && {
      rejoin: (request) => {
        if (isCommandRequest(request)) {
          return Promise.reject(new Error('this runner rejoins skills only'))
        }
        rejoined.push(request)
        return play(nextOf(rejoinScript, request))
      },
    }),
  }
  const steps = (ticket?: TicketId) =>
    calls.filter((c) => c.ticket === ticket).map((c) => (c.feedback !== undefined ? `${c.step} (revise)` : c.step))
  const attempts = (ticket: TicketId, step: string) =>
    calls.filter((call) => call.ticket === ticket && call.step === step).map((call) => call.attempt)
  return { runner, calls, commands, rejoined, steps, attempts }
}

/**
 * A runner whose runs end when the test says so: `pass`, `fail` and `crash` settle the oldest run of a step still
 * running, which lets a test prove that two steps ran at once. A run the machine aborted is no longer waiting. A
 * command step and a `report` step, which end a graph, pass at once.
 */
export function pendingRunner() {
  const calls: SkillRequest[] = []
  const running = new Map<string, { settle: (run: Promise<StepRun>) => void }[]>()
  const runner: StepRunner = {
    run: (request, options) => {
      // TODO: drop the match on `skill` once a step has none: `'wrap-up': { skill: 'report' }` still ends a graph.
      if (isCommandRequest(request) || keysOf(request.step).includes('report') || request.skill === 'report') {
        return Promise.resolve({ outcome: anOutcome() })
      }
      calls.push(request)
      return new Promise<StepRun>((resolve, reject) => {
        const queue = running.get(request.step) ?? []
        const run = { settle: (settled: Promise<StepRun>) => settled.then(resolve, reject) }
        queue.push(run)
        running.set(request.step, queue)
        options?.signal?.addEventListener('abort', () => queue.splice(queue.indexOf(run), 1))
      })
    },
  }
  const next = (step: string) => {
    const one = running.get(step)?.shift()
    if (one === undefined) {
      throw new Error(`no run of "${step}" is waiting`)
    }
    return one
  }
  const started = (step: string) => calls.filter((call) => call.step === step).length
  const finish = (step: string, outcome: Partial<StepOutcome>) =>
    next(step).settle(Promise.resolve({ outcome: anOutcome(outcome) }))
  return {
    runner,
    calls,
    started,
    pass: (step: string, outcome: Partial<StepOutcome> = {}) => finish(step, outcome),
    fail: (step: string, outcome: Partial<StepOutcome> = {}) => finish(step, { result: 'failed', ...outcome }),
    crash: (step: string) => next(step).settle(Promise.reject(new Error(`${step} crashed`))),
  }
}

/** The feature's records, kept as their logs are: one JSON line each. */
export function fakeRecords(before?: (owner: RecordOwner, line: RecordLine) => Promise<void>) {
  const files = new Map<string, string>()
  const append = async (owner: RecordOwner, line: RecordLine) => {
    await before?.(owner, line)
    const name = owner.ticket ?? 'feature'
    files.set(name, `${files.get(name) ?? ''}${JSON.stringify(line)}\n`)
  }
  const lines = (name: string) =>
    parseRecord(files.get(name) ?? '', {
      feature: id.FEATURE,
      ...(name === 'feature' ? {} : { ticket: TicketId.parse(name) }),
    })
  const records = (): Records => {
    const feature = lines('feature')
    return { feature, tickets: Object.fromEntries(ticketsOf(feature).map((ticket) => [ticket, lines(ticket)])) }
  }
  return { append, lines, records }
}

export interface WorkingCopySettings {
  changedSinceThrows?: number
  holdsCheckpoint?: boolean
  notKept?: string[]
}

export function fakeWorkingCopy(
  changes: Record<string, string[][]>,
  { changedSinceThrows = 0, holdsCheckpoint = true, notKept = [] }: WorkingCopySettings = {},
) {
  const calls: ['saveOutside' | 'restore', string[]][] = []
  const restored: string[][] = []
  const saved: { paths: string[] }[] = []
  let throwsLeft = changedSinceThrows
  const checkpoints: string[] = []
  const workingCopy: WorkingCopy = {
    checkpoint: async (request, options) => {
      const rejoined = options?.rejoin === true
      const given = rejoined ? undefined : options?.given
      checkpoints.push(`${request.step}${rejoined ? ' (rejoined)' : ''}${given === undefined ? '' : ' (given)'}`)
      return given ?? 'start'
    },
    holdsCheckpoint: async () => holdsCheckpoint,
    changedSince: async (request) => {
      if (throwsLeft > 0) {
        throwsLeft -= 1
        throw new Error('git failed')
      }
      return (
        (request.ticket && changes[`${request.ticket}:${request.step}`]?.shift()) ||
        changes[request.step]?.shift() ||
        []
      )
    },
    restore: async (_request, { paths }) => {
      restored.push(paths)
      calls.push(['restore', paths])
    },
    saveOutside: async (_request, { paths }) => {
      saved.push({ paths })
      calls.push(['saveOutside', paths])
      return paths.filter((path) => notKept.includes(path))
    },
    applyPatch: async () => {},
  }
  return { workingCopy, restored, saved, calls, checkpoints }
}
