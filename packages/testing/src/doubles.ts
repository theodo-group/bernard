import { ActorId } from '@bernard/contracts/actor-id'
import { TicketId } from '@bernard/contracts/ids'
import { CALL_SEPARATOR } from '@bernard/contracts/pipeline/segment-call'
import { StepNotFoundError, type StepRunner, type WorkingCopy } from '@bernard/orchestrator/ports'
import { parseRecord, type RecordLine } from '@bernard/orchestrator/record/layout'
import { type Records, ticketsOf } from '@bernard/orchestrator/record/records'
import {
  type AgentRequest,
  type CommandRequest,
  isCommandRequest,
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
  const calls: AgentRequest[] = []
  const commands: CommandRequest[] = []
  const rejoined: AgentRequest[] = []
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
  const nextOf = <T>(scripted: Record<string, T[]>, request: AgentRequest | CommandRequest) => {
    for (const key of keysOf(request.ref.step)) {
      const next =
        (request.ref.actorId.ticket && scripted[`${request.ref.actorId.ticket}:${key}`]?.shift()) ||
        scripted[key]?.shift()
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
          return Promise.reject(new Error('this runner rejoins agent steps only'))
        }
        rejoined.push(request)
        return play(nextOf(rejoinScript, request))
      },
    }),
  }
  const steps = (ticket?: TicketId) =>
    calls
      .filter((c) => c.ref.actorId.ticket === ticket)
      .map((c) => (c.feedback !== undefined ? `${c.ref.step} (revise)` : c.ref.step))
  const attempts = (ticket: TicketId, step: string) =>
    calls.filter((call) => call.ref.actorId.ticket === ticket && call.ref.step === step).map((call) => call.ref.attempt)
  return { runner, calls, commands, rejoined, steps, attempts }
}

/**
 * A runner whose runs end when the test says so: `pass`, `fail` and `crash` settle the oldest run of a step still
 * running, which lets a test prove that two steps ran at once. A run the machine aborted is no longer waiting. A
 * command step and a `report` step, which end a graph, pass at once.
 */
export function pendingRunner() {
  const calls: AgentRequest[] = []
  const running = new Map<string, { settle: (run: Promise<StepRun>) => void }[]>()
  const runner: StepRunner = {
    run: (request, options) => {
      if (isCommandRequest(request) || keysOf(request.ref.step).includes('report')) {
        return Promise.resolve({ outcome: anOutcome() })
      }
      calls.push(request)
      return new Promise<StepRun>((resolve, reject) => {
        const queue = running.get(request.ref.step) ?? []
        const run = { settle: (settled: Promise<StepRun>) => settled.then(resolve, reject) }
        queue.push(run)
        running.set(request.ref.step, queue)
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
  const started = (step: string) => calls.filter((call) => call.ref.step === step).length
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
export function fakeRecords(before?: (actorId: ActorId, line: RecordLine) => Promise<void>) {
  const files = new Map<string, string>()
  const append = async (actorId: ActorId, line: RecordLine) => {
    await before?.(actorId, line)
    const { name } = actorId
    files.set(name, `${files.get(name) ?? ''}${JSON.stringify(line)}\n`)
  }
  const featureActorId = new ActorId(id.FEATURE)
  const lines = (name: string) =>
    parseRecord(
      files.get(name) ?? '',
      name === featureActorId.name ? featureActorId : ActorId.forTicket(id.FEATURE, TicketId.parse(name)),
    )
  const records = (): Records => {
    const feature = lines(featureActorId.name)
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
      checkpoints.push(`${request.ref.step}${rejoined ? ' (rejoined)' : ''}${given === undefined ? '' : ' (given)'}`)
      return given ?? 'start'
    },
    holdsCheckpoint: async () => holdsCheckpoint,
    changedSince: async (request) => {
      if (throwsLeft > 0) {
        throwsLeft -= 1
        throw new Error('git failed')
      }
      return (
        (request.ref.actorId.ticket && changes[`${request.ref.actorId.ticket}:${request.ref.step}`]?.shift()) ||
        changes[request.ref.step]?.shift() ||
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
