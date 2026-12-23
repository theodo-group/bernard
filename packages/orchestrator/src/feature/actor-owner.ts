import type { FeatureName } from '@bernard/contracts/ids'
import { Owner } from '@bernard/contracts/owner'

/** The feature or the ticket whose machine runs under `actorId`, or undefined for an actor that runs a step. */
export function actorOwner(feature: FeatureName, actorId: string): Owner | undefined {
  const owner = Owner.ofActor(actorId, feature)
  return owner.actorId === actorId ? owner : undefined
}
