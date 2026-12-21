import type { DrivenFeature, RunStatus } from '@bernard/telemetry/runs/summary'
import { createContext, use } from 'react'
import type { RunView } from './derive.ts'

export interface Run {
  id: string
  view: RunView
  status: RunStatus
  /** The run goes on: what it shows still changes. */
  live: boolean
  inbox: boolean
  superseded: boolean
  /** The run that took this one over, when a run is picked and a later one resumed it. */
  supersededBy: string | undefined
  resuming: DrivenFeature['driver'] | undefined
  failure: string | undefined
}

// WARNING: this file imports types only, so that no hot reload evaluates it again: a second context would leave the pages that hold the first one without a run.
export const RunContext = createContext<Run | undefined>(undefined)

export function useRun(): Run {
  const run = use(RunContext)
  if (!run) {
    throw new Error('useRun needs a RunProvider')
  }
  return run
}
