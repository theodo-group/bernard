import type { AttemptId, FeatureName, StepId, TicketId } from '@bernard/contracts/ids'
import type { RunIdentity } from '@bernard/contracts/record/run-identity'
import type { ActorView } from '@bernard/orchestrator/status/standing'

export type RunStatus = 'preparing' | 'running' | 'done' | 'stalled' | 'failed' | 'interrupted'

export const isLive = (status: RunStatus) => status === 'preparing' || status === 'running'

export interface StepBaseline {
  medianMs: number
  p90Ms: number
  samples: number
}

export interface PendingCall {
  tool: string
  at: string
}

export interface ActorSummary {
  actor: string
  title?: string | undefined
  paths: string[]
  view?: ActorView | undefined
  since: string
  attempt?:
    | {
        step: StepId
        attempt: number
        id: AttemptId
        startedAt: string
        rejoined?: true | undefined
        lastActivityAt?: string | undefined
        waitingOn?: PendingCall | undefined
        baseline?: StepBaseline | undefined
      }
    | undefined
}

export type StepStatus = 'running' | 'passed' | 'failed' | 'blocked' | 'crashed'

export interface AttemptRef {
  run: string
  id: AttemptId
}

export interface RunSummary {
  id: string
  feature: FeatureName
  command: RunIdentity['command']
  pid: number
  slug?: string | undefined
  /** Undefined when the run never traced its pipeline, such as a `bernard run` refused on a feature that has a record. */
  pipelineName?: string | undefined
  status: RunStatus
  startedAt: string
  startedBy?: string | undefined
  updatedAt: string
  /** The run's latest `environment` event: what the runner does to the environment, and has done since the run opened. */
  environment?: { where: string; action: string; waited?: number | undefined; error?: string | undefined } | undefined
  resumes?: string | undefined
  resumedBy?: string | undefined
  actors: ActorSummary[]
  steps: {
    step: StepId
    downstream?: true | undefined
    status?: StepStatus | undefined
    lastAttempt?: AttemptRef | undefined
  }[]
  tickets: { id: TicketId; title?: string | undefined; lastAttempt?: AttemptRef | undefined }[]
}

export const isFeatureRun = (run: Pick<RunSummary, 'command' | 'pipelineName' | 'status'>) =>
  run.command !== 'block' && (run.pipelineName !== undefined || run.status === 'preparing')

export interface DrivenFeature {
  feature: string
  driver: { pid: number; since: string }
  inbox: boolean
}
