import { DecisionId, FeatureName, StepId, TicketId } from '@bernard/contracts/ids'
import { AllowedPaths } from '@bernard/contracts/record/record'
import type { OpenIssues } from '@bernard/contracts/tracker'
import type { DrivenFeature, RunSummary } from '@bernard/telemetry/runs/summary'
import { z } from 'zod'

const Filled = z.string().refine((text) => text.trim() !== '', 'must not be blank')

const HumanAnswerSchema = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('gate.approved') }),
  z.strictObject({ type: z.literal('gate.changesRequested'), feedback: Filled }),
  z.strictObject({ type: z.literal('pr.merged') }),
  z.strictObject({ type: z.literal('retry'), from: StepId.optional() }),
  z.strictObject({ type: z.literal('allow'), paths: AllowedPaths.min(1) }),
  z.strictObject({ type: z.literal('decisions.answered'), answers: z.record(DecisionId, Filled) }),
  z.strictObject({ type: z.literal('decisions.confirmed') }),
])
export type HumanAnswer = z.output<typeof HumanAnswerSchema>

export const LaunchId = z.string().regex(/^[\w-]{1,64}$/, 'must be 1 to 64 letters, digits, - or _')

export const RunRequestSchema = z.strictObject({
  launch: LaunchId,
  feature: FeatureName.optional(),
  pipeline: z.string().min(1).optional(),
  fresh: z.boolean(),
})
type RunRequest = z.output<typeof RunRequestSchema>

export const ResumeRequestSchema = z.strictObject({
  launch: LaunchId,
  feature: FeatureName,
  ticket: TicketId.optional(),
  event: HumanAnswerSchema.optional(),
  restartAttached: z.literal(true).optional(),
})
type ResumeRequest = z.output<typeof ResumeRequestSchema>

export const StopRequestSchema = z.strictObject({ feature: FeatureName })
type StopRequest = z.output<typeof StopRequestSchema>

export type StopResult = { stopped: FeatureName; pid: number } | { refused: string; why: 'idle' | 'unknown' }

export type { OpenIssues }

interface Pipelines {
  names: string[]
  defaultPipeline?: string | undefined
  generated: string[]
}

export interface ActionsPayload extends Pipelines {
  tracker: boolean
}

type RefusalReason = 'driven' | 'recorded' | 'refused'

export type ActionResult =
  | { started: FeatureName }
  | { answered: FeatureName }
  | { refused: string; why: RefusalReason; guide?: string }
  | { refused: string; why: 'stranded'; install?: string }

export type LaunchState = 'checking' | 'queued' | 'hosting' | 'spawning' | 'booting' | 'started' | 'failed'

export interface Launch {
  id: string
  command: 'run' | 'resume'
  feature: string
  state: LaunchState
  at: Partial<Record<LaunchState, string>> & { checking: string }
  place?: { place: number; of: number } | undefined
  pid?: number | undefined
  run?: string | undefined
  code?: number | undefined
  log: string[]
}

const ACTIVE: LaunchState[] = ['checking', 'queued', 'hosting', 'spawning', 'booting']

export const activeLaunch = (launch: Pick<Launch, 'state'>) => ACTIVE.includes(launch.state)

export type LaunchedRun = Pick<RunSummary, 'id' | 'feature' | 'startedAt' | 'pid'>

export interface Actions {
  pipelines: Pipelines
  run: (request: RunRequest) => Promise<ActionResult>
  resume: (request: ResumeRequest) => Promise<ActionResult>
  stop: (request: StopRequest) => Promise<StopResult>
  launches: (runs: LaunchedRun[]) => Launch[]
  dismiss: (launch: string) => void
  driven: (open: FeatureName[]) => Promise<DrivenFeature[]>
  trackerIssues?: () => Promise<OpenIssues>
}
