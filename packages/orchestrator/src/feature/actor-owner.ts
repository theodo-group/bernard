import { ActorRef } from '@bernard/contracts/actor-ref'
import type { FeatureName } from '@bernard/contracts/ids'

/** The feature or the ticket whose machine runs under `actorId`, or undefined for an actor that runs a step. */
export function actorOwner(feature: FeatureName, actorId: string): ActorRef | undefined {
  const owner = ActorRef.ofActor(actorId, feature)
  return owner.actorId === actorId ? owner : undefined
}
