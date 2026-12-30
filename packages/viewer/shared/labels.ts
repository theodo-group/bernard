import { ActorId } from '@bernard/contracts/actor-id'

function humanize(name: string): string {
  const words = name.replaceAll('-', ' ')
  return words.charAt(0).toUpperCase() + words.slice(1)
}

export function featureLabel(
  feature: string | undefined,
  slug: string | undefined,
): { name: string; id: string | undefined } {
  if (feature === undefined) {
    return { name: 'Run', id: undefined }
  }
  return slug === undefined ? { name: feature, id: undefined } : { name: humanize(slug), id: feature }
}

export function actorLabel(ticket: string | undefined): string {
  return ticket === undefined ? ActorId.nameOf(undefined) : ActorId.labelOf(ticket)
}
