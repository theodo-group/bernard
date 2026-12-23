import type { FeatureName, TicketId } from '@bernard/contracts/ids'
import type { FactoryVersion } from '@bernard/contracts/record/record'
import type { MachinePlatform, UsageRunner } from '@bernard/contracts/record/usage'
import type { Effort, ModelTier, StepKind } from '@bernard/contracts/step/step'
import type { StepDecisions } from '@bernard/telemetry/runs/step-baselines'
import { utcDay } from './day.ts'

export const FEATURE_STATES = ['in progress', 'blocked', 'done', 'unfinished'] as const

export type FeatureState = (typeof FEATURE_STATES)[number]

export const INTERVENTIONS = [
  'retry',
  'allow',
  'block',
  'decisions.answered',
  'questions.answered',
  'gate.changesRequested',
] as const

export type Intervention = (typeof INTERVENTIONS)[number]

export interface InterventionRow {
  event: Intervention
  ticket?: TicketId | undefined
  step?: string | undefined
  at: string
}

export interface ProjectFilters {
  states?: FeatureState[] | undefined
  from?: string | undefined
  to?: string | undefined
  steps?: string[] | undefined
  features?: string[] | undefined
}

export const keptBy =
  ({ states, from, to, features }: ProjectFilters) =>
  ({ feature, trackerKey, state, startedAt }: FeatureRow): boolean =>
    (states === undefined || states.includes(state)) &&
    (from === undefined || utcDay(startedAt) >= from) &&
    (to === undefined || utcDay(startedAt) <= to) &&
    (features === undefined ||
      features.includes(feature) ||
      (trackerKey !== undefined && features.includes(trackerKey)))

export interface StepRow {
  pipeline: string
  graph?: string | undefined
  step: string
  kind: 'agent' | 'interactive' | 'command' | 'gate' | 'parallel'
  stepKind?: StepKind | undefined
  harness?: string | undefined
  model?: ModelTier | undefined
  effort?: Effort | undefined
  maxAttempts?: number | undefined
  prompt?: string | undefined
  skill?: string | undefined
  command?: string | undefined
  scope?: string[] | undefined
}

interface PipelineSummary {
  name: string
  upstream: string[]
  graphs: { name: string; description?: string | undefined; mermaid: string }[]
}

export interface Spread {
  median: number
  max: number
}

export interface MachineProfile {
  runner: UsageRunner
  platform: MachinePlatform
  method: string
  attempts: number
  withoutMeasure: { cpuMs: number; peakMemoryBytes: number }
  cpuMs?: Spread
  peakMemoryBytes?: Spread
}

export interface StepProfile {
  step: string
  attempts: number
  firstPassRate: number
  passedAfterRetryRate: number
  notPassedRate: number
  medianMs?: number
  p90Ms?: number
  totalMs: number
  inputTokens?: number
  outputTokens?: number
  costUsd?: number
  aiCredits?: number
  models: string[]
  tiers: ModelTier[]
  efforts: Effort[]
  withoutUsage: number
  withoutModel: number
  machines: MachineProfile[]
  withoutMachine: number
  interventions: number
  decisions?: StepDecisions
}

export interface FeatureRow {
  feature: FeatureName
  state: FeatureState
  startedAt: string
  lastActivity: string
  attempts: number
  costUsd?: number
  aiCredits?: number
  durationMs: number
  ticketsDone: number
  ticketsTotal: number
  delivered: TicketId[]
  trackerKey?: string | undefined
  title?: string | undefined
  factory?: FactoryVersion | undefined
  interventions: InterventionRow[]
  past?: { slug?: string | undefined; upstreamSteps: number } | undefined
}

const SHORT_HASH = 7

/** The factory version a feature ran on, as the report names it: the core's version, then the overlay's commit. */
export const factoryVersionOf = (factory: FactoryVersion | undefined): string =>
  factory === undefined
    ? 'unknown'
    : [factory.version, factory.overlay?.slice(0, SHORT_HASH)].filter((part) => part !== undefined).join(' ')

/** The features' human interventions, one by one, the latest first. */
export const listedInterventions = (rows: FeatureRow[]): ListedIntervention[] =>
  rows
    .flatMap(({ feature, trackerKey, title, factory, interventions }) =>
      interventions.map((intervention) => ({
        ...intervention,
        feature,
        ...(trackerKey !== undefined && { trackerKey }),
        ...(title !== undefined && { title }),
        version: factoryVersionOf(factory),
      })),
    )
    .toSorted((a, b) => b.at.localeCompare(a.at))

export interface StepCounts {
  steps: Record<string, number>
  unknown: number
}

export interface MatrixRow {
  feature: FeatureName
  trackerKey?: string | undefined
  title?: string | undefined
  cells: StepCounts
}

export interface TrendPoint {
  period: string
  feature: FeatureName
  step?: string | undefined
  interventions: number
}

export interface FirstPass {
  ticketsClean: number
  ticketsDelivered: number
  rate?: number | undefined
}

export interface FactoryFigures {
  version: string
  firstRun: string
  interventions: number
  features: number
  tickets: number
  firstPass: FirstPass
}

/** One human intervention of the report, with the properties of the feature it landed on. */
export interface ListedIntervention extends InterventionRow {
  feature: FeatureName
  trackerKey?: string | undefined
  title?: string | undefined
  version: string
}

export interface InterventionReport {
  list: ListedIntervention[]
  byStep: StepCounts
  matrix: { steps: string[]; rows: MatrixRow[] }
  trend: Record<TrendPeriod, TrendPoint[]>
  firstPass: FirstPass
  byFactory: FactoryFigures[]
}

export interface ProjectTotals {
  features: number
  ticketsDone: number
  ticketsTotal: number
  attempts: number
  timedAttempts: number
  costUsd?: number
  aiCredits?: number
  inputTokens?: number
  outputTokens?: number
  durationMs: number
}

export interface SkippedFeature {
  feature: FeatureName
  reason: string
}

export interface Project {
  config: {
    defaultPipeline?: string | undefined
    pipelines: PipelineSummary[]
    steps: StepRow[]
    adapters: {
      tracker?: { type: string } | undefined
      forge: { type: string }
      runner?: { type: string } | undefined
      records: { type: string }
      telemetry: { type: string }
    }
  }
  features: FeatureRow[]
  totals: ProjectTotals
  steps: StepProfile[]
  interventions: InterventionReport
  skipped: SkippedFeature[]
}

export type ReadProject = (filters: ProjectFilters, reading: string) => Promise<Project>

export const EXPORT_FORMATS = ['csv', 'html'] as const

export type ExportFormat = (typeof EXPORT_FORMATS)[number]

export const TREND_PERIODS = ['week', 'month'] as const

export type TrendPeriod = (typeof TREND_PERIODS)[number]

export type ExportInterventions = (
  filters: ProjectFilters,
  request: { format: ExportFormat; by: TrendPeriod; reading: string },
) => Promise<string>
