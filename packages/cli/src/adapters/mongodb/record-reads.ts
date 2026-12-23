import { ActorId } from '@bernard/contracts/actor-id'
import { FeatureName, TicketId } from '@bernard/contracts/ids'
import { attemptDir } from '@bernard/orchestrator/record/layout'
import type { RecordReads } from '#cli/records/port.ts'
import { connectMongodb, type MongodbCollections } from './connection.ts'

/** The reads over the collections opened by `open`: each line is rebuilt as the JSON line the branch adapter stores. */
export function readsOver(
  features: string,
  { open, close }: { open: () => Promise<MongodbCollections>; close: () => Promise<void> },
): RecordReads {
  const read = async (actorId: ActorId): Promise<string | undefined> => {
    const { lines } = await open()
    const found = await lines
      .find({ feature: actorId.feature, ticket: actorId.ticket ?? null })
      .sort({ seq: 1 })
      .toArray()
    return found.length === 0 ? undefined : found.map(({ at, line }) => `${JSON.stringify({ at, ...line })}\n`).join('')
  }

  const featuresOf = async (): Promise<FeatureName[]> => {
    const { lines } = await open()
    return (await lines.distinct('feature', { ticket: null })).map((name) => FeatureName.parse(name))
  }

  return {
    read,
    close,
    copyOf: () => undefined,

    async tickets(feature) {
      const { lines } = await open()
      const found = await lines.distinct('ticket', { feature })
      return found.flatMap((ticket) => (ticket === null ? [] : [TicketId.parse(ticket)])).sort()
    },

    features: featuresOf,

    async all() {
      const reads = await Promise.all(
        (await featuresOf()).map(async (feature) => ({ feature, record: await read(new ActorId(feature)) })),
      )
      return reads.flatMap(({ feature, record }) => (record === undefined ? [] : [{ feature, record }]))
    },

    async readAttempt(actorId, attempt) {
      const { files } = await open()
      const found = await files.findOne({
        feature: actorId.feature,
        ticket: actorId.ticket ?? null,
        step: attempt.step,
        attempt: attempt.attempt,
        path: `${attemptDir(features, { actorId, ...attempt })}/handoff.json`,
      })
      return found?.content ?? ''
    },
  }
}

/** The records of the project in MongoDB, read through the connection string of the environment: no clone, no fetch. */
export function createMongodbRecordReads(
  config: { database: string },
  { features, env }: { features: string; env: Record<string, string | undefined> },
): RecordReads {
  return readsOver(features, connectMongodb(config, { env, ensureIndexes: false }))
}
