import type { FeatureSummary } from '@bernard/telemetry/runs/features'
import { isLive, type RunSummary } from '@bernard/telemetry/runs/summary'
import type { TFunction } from 'i18next'

export interface FeatureFilter {
  mine?: true | undefined
  by?: string | undefined
  user?: string | undefined
}

const RECENT = 10

function filterFeatures(features: FeatureSummary[], { mine, by, user }: FeatureFilter): FeatureSummary[] {
  return features.filter(
    ({ startedBy }) =>
      (mine === undefined || (user !== undefined && startedBy.includes(user))) &&
      (by === undefined || startedBy.includes(by)),
  )
}

export function homeFeatures(
  features: FeatureSummary[],
  filter: FeatureFilter,
): { live: FeatureSummary[]; recent: FeatureSummary[] } {
  const kept = filterFeatures(features, filter)
  return {
    live: kept.filter((feature) => isLive(feature.latest.status)),
    recent: kept.filter((feature) => !isLive(feature.latest.status)).slice(0, RECENT),
  }
}

export const startersOf = (features: FeatureSummary[]): string[] =>
  [...new Set(features.flatMap(({ startedBy }) => startedBy))].sort((a, b) => a.localeCompare(b))

export const startedByLabel = (startedBy: string[], t: TFunction): string =>
  startedBy.length === 0 ? t('common.unknown') : startedBy.join(', ')

export const runStarterLabel = (run: Pick<RunSummary, 'startedBy'>, t: TFunction): string =>
  run.startedBy ?? t('common.unknown')
