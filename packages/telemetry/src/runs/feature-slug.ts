import { branchNamingOf, DEFAULT_BRANCH_TEMPLATES } from '@bernard/contracts/config/branch-naming'
import type { FeatureName } from '@bernard/contracts/ids'
import type { PastTraceEvent } from '#telemetry/trace.ts'

type StepEvent = Extract<PastTraceEvent, { type: 'step.start' | 'step.end' }>

function passedSlug(event: StepEvent): string | undefined {
  if (event.type === 'step.end' && event.ticket === undefined && event.outcome?.result === 'passed') {
    return event.outcome.slug || undefined
  }
  return undefined
}

function branchSlug(event: StepEvent, slugOf: (branch: string) => string | undefined): string | undefined {
  const branch = event.request?.featureBranch ?? (event.ticket === undefined ? event.request?.branch : undefined)
  return branch === undefined ? undefined : slugOf(branch)
}

export function featureSlug(feature: FeatureName | undefined, events: PastTraceEvent[]): string | undefined {
  if (feature === undefined) {
    return undefined
  }
  const templates = events.find((event) => event.type === 'run.pipeline')?.branches
  const naming = branchNamingOf(templates ?? DEFAULT_BRANCH_TEMPLATES)
  const slugOf = (branch: string) => naming.branchSlug(feature, branch)
  for (const event of events) {
    if (event.type !== 'step.start' && event.type !== 'step.end') {
      continue
    }
    const slug = passedSlug(event) ?? branchSlug(event, slugOf)
    if (slug !== undefined) {
      return slug
    }
  }
  return undefined
}
