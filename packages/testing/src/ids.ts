import { BranchName, FeatureName, StepId, TicketId } from '@bernard/contracts/ids'
import type { DEFAULT_GRAPH, DEFAULT_UPSTREAM } from '@bernard/contracts/pipeline/pipeline'
import type { GATED_STEPS, REVIEWED_UPSTREAM } from '#testing/feature.ts'

type DefaultStep =
  | keyof typeof DEFAULT_GRAPH.steps
  | keyof typeof DEFAULT_UPSTREAM.steps
  | keyof typeof GATED_STEPS
  | keyof typeof REVIEWED_UPSTREAM.steps

export const id = {
  defaultStep: (id: DefaultStep): StepId => StepId.parse(id),
  FEATURE: FeatureName.parse('invoices'),
  FIRST_TICKET: TicketId.parse('01'),
  SECOND_TICKET: TicketId.parse('02'),
  THIRD_TICKET: TicketId.parse('03'),
  MAIN_BRANCH: BranchName.parse('main'),
}
