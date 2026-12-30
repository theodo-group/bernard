import type { FactoryConfig } from '@bernard/contracts/config'
import { type BranchNaming, branchNamingOf } from '@bernard/contracts/config/branch-naming'
import type { BranchName } from '@bernard/contracts/ids'
import type { Pipeline } from '@bernard/contracts/pipeline/pipeline'
import type { StepContext, StepOutcome } from '#orchestrator/step/step.ts'

export const namingOf = ({ branches }: Pick<FactoryConfig, 'branches'>): BranchNaming => branchNamingOf(branches)

/** The slug an outcome names the feature's branch with: only a passed result's (IDR branches-and-pull-requests). */
export const slugOf = (outcome: StepOutcome): string | undefined =>
  outcome.result === 'passed' ? outcome.slug : undefined

export const perTicketBaseBranch = (pipeline: Pick<Pipeline, 'delivery' | 'baseBranch'>): BranchName | undefined =>
  pipeline.delivery.pullRequests === 'per-ticket' ? pipeline.baseBranch : undefined

export const ticketBaseBranch = ({
  feature,
  slug,
  pipeline,
  naming,
}: Pick<StepContext, 'feature' | 'slug' | 'pipeline' | 'naming'>) =>
  perTicketBaseBranch(pipeline) ?? naming.featureBranch(feature, slug)
