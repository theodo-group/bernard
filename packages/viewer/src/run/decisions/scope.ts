import { ActorId } from '@bernard/contracts/actor-id'
import { AttemptRef } from '@bernard/contracts/step/attempt-ref'
import { actorName } from '#viewer/src/format.ts'
import type { PlacedDecision } from './decisions.ts'

export const scopeOf = ({ ticket, step }: { ticket?: string | undefined; step: string }) =>
  `${ActorId.machineIdOf(ticket)}/${step}`

export const scopeLabel = (scope: string) => actorName(scope).replace('/', ' · ')

export const placeLabel = ({ step, attempt }: PlacedDecision) =>
  attempt === undefined ? step : AttemptRef.labelOf({ step, attempt })

export const inScope = (decisions: PlacedDecision[], scope: string | undefined) =>
  scope === undefined ? decisions : decisions.filter((placed) => scopeOf(placed) === scope)

export function decisionScopes(decisions: PlacedDecision[]): { scope: string; count: number }[] {
  const counts = new Map<string, number>()
  for (const scope of decisions.map(scopeOf)) {
    counts.set(scope, (counts.get(scope) ?? 0) + 1)
  }
  return [...counts].map(([scope, count]) => ({ scope, count }))
}

interface DecisionSection {
  key: string
  first: PlacedDecision
  decisions: PlacedDecision[]
}

export function decisionSections(decisions: PlacedDecision[]): DecisionSection[] {
  const sections = new Map<string, DecisionSection>()
  for (const placed of decisions) {
    const key = `${scopeOf(placed)}#${placed.attempt ?? ''}`
    const section = sections.get(key) ?? { key, first: placed, decisions: [] }
    section.decisions.push(placed)
    sections.set(key, section)
  }
  return [...sections.values()]
}
