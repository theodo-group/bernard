import { missingOf, readEnv } from '@bernard/contracts/env'
import type { Collection, MongoClient } from 'mongodb'
import { ConfigError } from '#cli/config.ts'
import { RecordError } from '#cli/records/records.ts'
import type { FileDocument, LineDocument } from './documents.ts'
import { MONGODB_RECORDS_ENV } from './env.ts'

export interface MongodbCollections {
  client: MongoClient
  lines: Collection<LineDocument>
  files: Collection<FileDocument>
}

/**
 * One client for the adapter, opened on first use and ended by `close`: it checks that the server is a replica set, which the transactions
 * need, and with `ensureIndexes` creates the indexes, which is idempotent. A failed attempt is not kept: the next use tries again.
 */
export function connectMongodb(
  { database }: { database: string },
  { env, ensureIndexes }: { env: Record<string, string | undefined>; ensureIndexes: boolean },
): { open: () => Promise<MongodbCollections>; close: () => Promise<void> } {
  const read = readEnv(MONGODB_RECORDS_ENV, env)
  const { uri } = read
  if (uri === undefined) {
    throw new ConfigError(
      `\`adapters.records\` is mongodb: set ${missingOf(MONGODB_RECORDS_ENV, read).join(', ')} in the working copy's environment, or forward it with \`--forward <NAME>\``,
    )
  }

  let opened: Promise<MongodbCollections> | undefined
  const connect = async (): Promise<MongodbCollections> => {
    const mongodb = await import('mongodb')
    const client = new mongodb.MongoClient(uri)
    try {
      await client.connect()
      const db = client.db(database)
      const { setName, msg } = await db.admin().command({ hello: 1 })
      if (setName === undefined && msg !== 'isdbgrid') {
        throw new RecordError(
          'the records adapter `mongodb` needs a replica set or a sharded cluster (start a self-hosted mongod with `--replSet` and `rs.initiate()`)',
        )
      }
      const lines = db.collection<LineDocument>('records')
      const files = db.collection<FileDocument>('record_files')
      if (ensureIndexes) {
        await lines.createIndex({ feature: 1, ticket: 1, seq: 1 }, { unique: true })
        await files.createIndex({ feature: 1, ticket: 1, step: 1, attempt: 1 })
      }
      return { client, lines, files }
    } catch (error) {
      await client.close()
      throw error
    }
  }

  return {
    open: () => {
      if (opened === undefined) {
        opened = connect()
        opened.catch(() => {
          opened = undefined
        })
      }
      return opened
    },

    async close() {
      const connected = opened
      opened = undefined
      await (await connected?.catch(() => undefined))?.client.close()
    },
  }
}
