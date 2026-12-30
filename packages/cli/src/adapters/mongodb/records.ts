import type { ActorId } from '@bernard/contracts/actor-id'
import type { FeatureName } from '@bernard/contracts/ids'
import { AttemptRef } from '@bernard/contracts/step/attempt-ref'
import { attemptOfPath, type RecordLine, recordDir } from '@bernard/orchestrator/record/layout'
import { messageOf } from '#cli/errors.ts'
import type { RecordsContext, RecordsPort } from '#cli/records/port.ts'
import { serialQueues } from '#cli/records/queue.ts'
import { RecordError } from '#cli/records/records.ts'
import { readTar } from '#cli/records/tar.ts'
import { refuseLeak } from '#cli/runners/leaks.ts'
import { connectMongodb } from './connection.ts'
import type { FileDocument } from './documents.ts'
import { readsOver } from './record-reads.ts'

/** The files of an attempt as documents: a tar path is `<record dir>/<step>-<attempt>/<file>`. */
function documentsOf(files: string, { actorId, features }: { actorId: ActorId; features: string }): FileDocument[] {
  const folder = `${recordDir(features, actorId)}/`
  return readTar(Buffer.from(files, 'base64')).flatMap(({ path, content }) => {
    if (!path.startsWith(folder)) {
      return []
    }
    const ref = attemptOfPath(features, { actorId, path })
    if (ref === undefined) {
      throw new RecordError(`${path}: a record file belongs in the folder of a step's attempt, \`<step>-<attempt>\``)
    }
    return [
      {
        feature: actorId.feature,
        ticket: actorId.ticket ?? null,
        step: ref.step,
        attempt: ref.attempt,
        path,
        content: content.toString('utf8'),
      },
    ]
  })
}

const attemptsOf = (documents: FileDocument[]) => [
  ...new Map(documents.map((document) => [AttemptRef.folderOf(document), document])).values(),
]

/**
 * The records in a MongoDB database (ADR-0063): a document per line and per file, written in one transaction per
 * line. Each line takes the next `seq` of its log, which orders the reads. A feature's writes run one after the
 * other, and a write that fails rejects `append` and `settled`.
 */
export function createMongodbRecords({ database }: { database: string }, context: RecordsContext): RecordsPort {
  const { features, secrets, onFatal } = context
  const { open, close } = connectMongodb({ database }, { env: context.env, ensureIndexes: true })
  const queue = serialQueues()
  const failures = new Map<FeatureName, string>()
  const reads = readsOver(features, { open, close })

  const afterWrites =
    <Args extends unknown[], Result>(read: (...args: Args) => Promise<Result>) =>
    async (...args: Args): Promise<Result> => {
      await queue.idle()
      return read(...args)
    }

  const checked = (documents: FileDocument[], line: unknown) => {
    for (const { path, content } of documents) {
      const [nameRule] = secrets.scan(path)
      if (nameRule !== undefined) {
        refuseLeak(onFatal, { file: '[file name]', rule: nameRule })
      }
      const [rule] = secrets.scan(content)
      if (rule !== undefined) {
        refuseLeak(onFatal, { file: path, rule })
      }
    }
    const [rule] = secrets.scan(JSON.stringify(line))
    if (rule !== undefined) {
      refuseLeak(onFatal, { file: 'the line', rule })
    }
  }

  return {
    close,
    read: afterWrites(reads.read),
    tickets: afterWrites(reads.tickets),
    features: afterWrites(reads.features),
    all: afterWrites(reads.all),
    readAttempt: afterWrites(reads.readAttempt),
    copyOf: reads.copyOf,

    async append(actorId: ActorId, { line, files }: { line: RecordLine; files?: string | undefined }) {
      const collections = await open()
      const at = new Date().toISOString()
      const redacted = Object.fromEntries(Object.entries(line).map(([key, value]) => [key, secrets.redact(value)]))
      const documents = files === undefined || files === '' ? [] : documentsOf(files, { actorId, features })
      checked(documents, redacted)
      const ticket = actorId.ticket ?? null
      try {
        await queue.run(actorId.feature, () =>
          collections.client.withSession((session) =>
            session.withTransaction(async () => {
              for (const { step, attempt } of attemptsOf(documents)) {
                await collections.files.deleteMany({ feature: actorId.feature, ticket, step, attempt }, { session })
              }
              if (documents.length > 0) {
                await collections.files.insertMany(documents, { session })
              }
              const last = await collections.lines.findOne(
                { feature: actorId.feature, ticket },
                { session, sort: { seq: -1 }, projection: { seq: 1 } },
              )
              const seq = (last?.seq ?? 0) + 1
              await collections.lines.insertOne(
                { feature: actorId.feature, ticket, seq, at, line: redacted },
                { session },
              )
            }),
          ),
        )
      } catch (error) {
        failures.set(actorId.feature, messageOf(error))
        throw error
      }
    },

    async clear(feature) {
      const collections = await open()
      await queue.run(feature, async () => {
        await collections.client.withSession((session) =>
          session.withTransaction(async () => {
            await collections.lines.deleteMany({ feature }, { session })
            await collections.files.deleteMany({ feature }, { session })
          }),
        )
      })
      failures.delete(feature)
    },

    async settled() {
      await queue.idle()
      if (failures.size > 0) {
        const failed = [...failures].map(([feature, error]) => `${feature}: ${error}`).join('; ')
        throw new Error(`a record was written but not stored: ${failed}`)
      }
    },
  }
}
