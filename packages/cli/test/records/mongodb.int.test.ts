import { createServer } from 'node:net'
import { ActorId } from '@bernard/contracts/actor-id'
import { readEnv, secretsOf } from '@bernard/contracts/env'
import { AttemptRef } from '@bernard/contracts/step/attempt-ref'
import { recordLog } from '@bernard/orchestrator/record/layout'
import { id } from '@bernard/testing/ids'
import { PAST_PIPELINES } from '@bernard/testing/past-pipelines'
import { MongoClient } from 'mongodb'
import { MongoMemoryReplSet, MongoMemoryServer } from 'mongodb-memory-server'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { MONGODB_RECORDS_ENV } from '#cli/adapters/mongodb/env.ts'
import { createMongodbRecordReads } from '#cli/adapters/mongodb/record-reads.ts'
import { createMongodbRecords } from '#cli/adapters/mongodb/records.ts'
import { ConfigError } from '#cli/config.ts'
import { digest } from '#cli/optimise/digest.ts'
import type { CreateRecordReads } from '#cli/records/port.ts'
import { ReplayError } from '#cli/records/records.ts'
import { createSecrets } from '#cli/secrets.ts'
import { featureStatus, featureStatuses } from '#cli/status.ts'
import { SECRET } from '#cli-test/helpers/fakes/secrets.ts'
import { jiraGitProject } from '#cli-test/helpers/projects/bin-fixtures.ts'
import { recordFeature } from '#cli-test/helpers/projects/status-project.ts'
import { PAST_AT, pastLines } from '#cli-test/helpers/records/past-records.ts'
import { filesOf } from '#cli-test/helpers/records/record-files.ts'
import {
  attemptsOf,
  describeRecordsPort,
  feature,
  first,
  type RecordsPortSetup,
  result,
  step,
} from '#cli-test/helpers/suites/records-contract.ts'

// A collection that refuses every document: its validator wants a field no line has.
// biome-ignore lint/style/useNamingConvention: a MongoDB operator
const REJECTING = { validator: { $jsonSchema: { bsonType: 'object', required: ['never'] } } }
// biome-ignore lint/style/useNamingConvention: MongoDB's key
const NO_ID = { _id: 0 }
const FEATURES = 'docs/features'
const ATTEMPT_DIR = 'docs/features/demo/.pipeline/01/implement-1'

let replSet: MongoMemoryReplSet
let client: MongoClient
let databases = 0

beforeAll(async () => {
  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } })
  client = await new MongoClient(replSet.getUri()).connect()
}, 120_000)

afterAll(async () => {
  await client.close()
  await replSet.stop()
})

const freePort = () =>
  new Promise<number>((resolve, reject) => {
    const server = createServer()
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      server.close(() =>
        typeof address === 'object' && address !== null ? resolve(address.port) : reject(new Error('no port')),
      )
    })
    server.on('error', reject)
  })

const newDatabase = () => `records${++databases}`

function adapterOn(
  { uri, database }: { uri: string | undefined; database: string },
  { onFatal = () => {}, secret = { name: 'TOKEN', value: SECRET } }: Partial<RecordsPortSetup> = {},
) {
  const env = uri === undefined ? {} : { BERNARD_RECORDS_MONGODB_URI: uri }
  return createMongodbRecords(
    { database },
    {
      root: '/unused',
      scratch: 'tmp/factory',
      features: FEATURES,
      secrets: createSecrets([secret, ...secretsOf(MONGODB_RECORDS_ENV, readEnv(MONGODB_RECORDS_ENV, env))]),
      env,
      onFatal,
    },
  )
}

const mongodbRecordReads: CreateRecordReads = (config, context) => {
  if (config.type !== 'mongodb') {
    throw new Error(`the records adapter is ${config.type}, not mongodb`)
  }
  return createMongodbRecordReads(config, context)
}

const pathsIn = async (database: string) => {
  const db = client.db(database)
  const lines = await db.collection('records').find().toArray()
  const files = await db.collection('record_files').find().toArray()
  return [
    ...lines.map(({ feature: name, ticket }) => recordLog(FEATURES, ActorId.of(name, ticket ?? undefined))),
    ...files.map(({ path }) => path),
  ].sort()
}

describeRecordsPort('a mongodb database', async ({ onFatal, secret }) => {
  const database = newDatabase()
  const records = adapterOn({ uri: replSet.getUri(), database }, { onFatal, secret })
  return {
    records,
    failWrites: async () => {
      await client.db(database).createCollection('records', REJECTING)
    },
    writeError: /a record was written but not stored: demo: .*Document failed validation/,
    stored: async (actorId) => {
      const found = await client
        .db(database)
        .collection('records')
        .find({ feature: actorId.feature, ticket: actorId.ticket ?? null })
        .sort({ seq: 1 })
        .toArray()
      return found.map(({ at, line }) => `${JSON.stringify({ at, ...line })}\n`).join('')
    },
    paths: () => pathsIn(database),
  }
})

describe('the records in a mongodb database', () => {
  it('creates the indexes of both collections on first use', async () => {
    const database = newDatabase()
    const records = adapterOn({ uri: replSet.getUri(), database })

    await records.append(first, { line: result(1) })
    await records.settled()

    const db = client.db(database)
    const keys = async (name: string) => (await db.collection(name).indexes()).map(({ key }) => key)
    expect(await keys('records')).toContainEqual({ feature: 1, ticket: 1, seq: 1 })
    expect(await keys('record_files')).toContainEqual({ feature: 1, ticket: 1, step: 1, attempt: 1 })
  })

  it('creates no index and no collection when it only reads', async () => {
    const database = newDatabase()
    const uri = replSet.getUri()
    const db = client.db(database)
    await db.collection('records').insertOne({ feature: 'demo', ticket: '01', seq: 1, at: 'now', line: result(1) })

    const reads = createMongodbRecordReads(
      { database },
      { features: FEATURES, env: { BERNARD_RECORDS_MONGODB_URI: uri } },
    )
    expect(attemptsOf(await reads.read(first))).toEqual([1])
    await reads.close()

    expect((await db.collection('records').indexes()).map(({ name }) => name)).toEqual(['_id_'])
    expect(await db.listCollections({ name: 'record_files' }).toArray()).toEqual([])
  })

  it('reads a log in the order it was stored, though the writer of its first line had a clock running ahead', async () => {
    const database = newDatabase()
    await client
      .db(database)
      .collection('records')
      .insertOne({ feature: 'demo', ticket: '01', seq: 1, at: '2999-01-01T00:00:00.000Z', line: result(1) })
    const records = adapterOn({ uri: replSet.getUri(), database })

    await records.append(first, { line: result(2) })
    await records.settled()

    expect(attemptsOf(await records.read(first))).toEqual([1, 2])
  })

  it('fails to settle after a write that did not land, naming the feature and the error', async () => {
    const database = newDatabase()
    await client.db(database).createCollection('records', REJECTING)
    const records = adapterOn({ uri: replSet.getUri(), database })

    await expect(records.append(first, { line: result(1) })).rejects.toThrow(/Document failed validation/)

    await expect(records.settled()).rejects.toThrow(
      /^a record was written but not stored: demo: .*Document failed validation/,
    )
  })

  it('settles again once the feature whose write did not land is cleared', async () => {
    const database = newDatabase()
    await client.db(database).createCollection('records', REJECTING)
    const records = adapterOn({ uri: replSet.getUri(), database })
    await expect(records.append(first, { line: result(1) })).rejects.toThrow(/Document failed validation/)

    await records.clear(feature)

    await expect(records.settled()).resolves.toBeUndefined()
  })

  it('names no branch for a feature that has no record', async () => {
    const database = newDatabase()

    const refused = featureStatus({
      cwd: jiraGitProject('main', `{ type: 'mongodb', database: '${database}' }`),
      feature: id.FEATURE,
      createRecordReads: mongodbRecordReads,
      env: { BERNARD_RECORDS_MONGODB_URI: replSet.getUri() },
    })

    await expect(refused).rejects.toThrow(/^feature invoices has no record$/)
  })

  it('refuses a feature whose record holds a step again after its result, naming no file to push', async () => {
    const database = newDatabase()
    const uri = replSet.getUri()
    const records = adapterOn({ uri, database })
    await recordFeature(id.FEATURE, (actorId, line) => records.append(actorId, { line }))
    await records.settled()
    await records.close()
    const lines = client.db(database).collection('records')
    const pair = { feature: id.FEATURE, ticket: id.FIRST_TICKET }
    const [kept, ...rest] = await lines.find(pair, { projection: NO_ID }).sort({ seq: 1 }).toArray()
    const crash = { kind: 'crash', step: 'implement', attempt: 1, error: 'the run stopped while the step ran' }
    await lines.deleteMany(pair)
    await lines.insertMany(
      [kept, { ...pair, at: kept?.at, line: crash }, ...rest].map((line, index) => ({ ...line, seq: index + 1 })),
    )

    const refused = featureStatus({
      cwd: jiraGitProject('main', `{ type: 'mongodb', database: '${database}' }`),
      feature: id.FEATURE,
      createRecordReads: mongodbRecordReads,
      env: { BERNARD_RECORDS_MONGODB_URI: uri },
    })

    await expect(refused).rejects.toBeInstanceOf(ReplayError)
    await expect(refused).rejects.toThrow(
      'its line 1 already holds the result of implement #1: a resume that had not read line 1 ran the step again. Remove line 1, then `bernard resume invoices` carries the run on',
    )
  })

  it('reads the features v0.1.3 and v0.1.4 recorded into the digest and the status', async () => {
    const database = newDatabase()
    const uri = replSet.getUri()
    const versions = ['v0.1.3', 'v0.1.4'] as const
    await client
      .db(database)
      .collection('records')
      .insertMany(
        versions.flatMap((version) => {
          const { feature: own, ticket } = pastLines(PAST_PIPELINES[version])
          const documents = (lines: object[], ticket: string | null) =>
            lines.map((line, seq) => ({ feature: version, ticket, seq, at: new Date(PAST_AT), line }))
          return [...documents(own, null), ...documents(ticket, '01')]
        }),
      )
    const options = {
      cwd: jiraGitProject('main', `{ type: 'mongodb', database: '${database}' }`),
      createRecordReads: mongodbRecordReads,
      env: { BERNARD_RECORDS_MONGODB_URI: uri },
    }

    const { features, skipped, causes } = await digest(options)
    const { past } = await featureStatuses({ ...options, limit: 10 })

    expect([features, skipped]).toEqual([versions, []])
    expect(causes).toMatchObject([{ key: 'failure:validate:checks-red', count: 2 }])
    expect(past.map(({ feature: name, outcome }) => [name, outcome.ended]).toSorted()).toEqual(
      versions.map((version) => [version, true]),
    )
  })

  it('stores a document per line and per file, in a readable shape', async () => {
    const database = newDatabase()
    const records = adapterOn({ uri: replSet.getUri(), database })

    await records.append(first, { line: result(1), files: filesOf({ [`${ATTEMPT_DIR}/handoff.json`]: '{"a":1}' }) })
    await records.append(new ActorId(feature), { line: result(2) })
    await records.settled()

    const db = client.db(database)
    const lines = await db.collection('records').find({}, { projection: NO_ID }).sort({ ticket: -1 }).toArray()
    expect(lines).toEqual([
      { feature: 'demo', ticket: '01', seq: 1, at: expect.any(String), line: result(1) },
      { feature: 'demo', ticket: null, seq: 1, at: expect.any(String), line: result(2) },
    ])
    expect(await db.collection('record_files').find({}, { projection: NO_ID }).toArray()).toEqual([
      {
        feature: 'demo',
        ticket: '01',
        step,
        attempt: 1,
        path: `${ATTEMPT_DIR}/handoff.json`,
        content: '{"a":1}',
      },
    ])
  })

  it('stores neither the line nor the files of a transaction that fails', async () => {
    const database = newDatabase()
    const db = client.db(database)
    await db.createCollection('records', REJECTING)
    const records = adapterOn({ uri: replSet.getUri(), database })

    await expect(
      records.append(first, { line: result(1), files: filesOf({ [`${ATTEMPT_DIR}/handoff.json`]: '{"a":1}' }) }),
    ).rejects.toThrow(/Document failed validation/)
    await expect(records.settled()).rejects.toThrow(/not stored/)

    expect(await db.collection('records').countDocuments()).toBe(0)
    expect(await db.collection('record_files').countDocuments()).toBe(0)
  })

  it('keeps the files of an attempt that a failed transaction would have replaced', async () => {
    const database = newDatabase()
    const db = client.db(database)
    const records = adapterOn({ uri: replSet.getUri(), database })
    await records.append(first, { line: result(1), files: filesOf({ [`${ATTEMPT_DIR}/handoff.json`]: '{"run":1}' }) })
    await records.settled()
    await db.collection('records').drop()
    await db.createCollection('records', REJECTING)

    await expect(
      records.append(first, { line: result(1), files: filesOf({ [`${ATTEMPT_DIR}/handoff.json`]: '{"run":2}' }) }),
    ).rejects.toThrow(/Document failed validation/)

    expect(await records.readAttempt(new AttemptRef(first, { step, attempt: 1 }))).toBe('{"run":1}')
  })

  it.each([
    ['a file beside the attempt folders', 'docs/features/demo/.pipeline/01/notes.txt'],
    ['a file named like an attempt folder', 'docs/features/demo/.pipeline/01/implement-1'],
  ])('refuses %s', async (_, path) => {
    const records = adapterOn({ uri: replSet.getUri(), database: newDatabase() })

    await expect(records.append(first, { line: result(1), files: filesOf({ [path]: 'x' }) })).rejects.toThrow(
      /belongs in the folder of a step's attempt/,
    )
  })

  it('ignores a file that is not under the record of its actor', async () => {
    const database = newDatabase()
    const records = adapterOn({ uri: replSet.getUri(), database })

    await records.append(first, { line: result(1), files: filesOf({ 'docs/features/other/x.txt': 'x' }) })
    await records.settled()

    expect(await client.db(database).collection('record_files').countDocuments()).toBe(0)
  })

  it('reads the records through the reads alone', async () => {
    const database = newDatabase()
    const uri = replSet.getUri()
    const records = adapterOn({ uri, database })
    await records.append(first, { line: result(1) })
    await records.settled()

    const reads = createMongodbRecordReads(
      { database },
      { features: FEATURES, env: { BERNARD_RECORDS_MONGODB_URI: uri } },
    )

    expect(attemptsOf(await reads.read(first))).toEqual([1])
  })

  it('names the replica set when the server is a standalone one', async () => {
    const standalone = await MongoMemoryServer.create()
    try {
      const records = adapterOn({ uri: standalone.getUri(), database: newDatabase() })

      await expect(records.append(first, { line: result(1) })).rejects.toThrow(/needs a replica set/)
      await expect(records.read(first)).rejects.toThrow(/needs a replica set/)
    } finally {
      await standalone.stop()
    }
  })

  it.each([
    ['writes', (records: ReturnType<typeof adapterOn>) => records.append(first, { line: result(1) })],
    ['reads', (records: ReturnType<typeof adapterOn>) => records.read(first)],
  ])('retries the connection on the next use, when a first one %s failed', async (_, use) => {
    const port = await freePort()
    const uri = `mongodb://127.0.0.1:${port}/?replicaSet=retry&serverSelectionTimeoutMS=300`
    const records = adapterOn({ uri, database: newDatabase() })

    await expect(use(records)).rejects.toThrow()
    const server = await MongoMemoryReplSet.create({ replSet: { name: 'retry', count: 1 }, instanceOpts: [{ port }] })
    try {
      await expect(use(records)).resolves.not.toThrow()
    } finally {
      await server.stop()
    }
  })

  it('reports a missing connection string by its name when the adapter is created', () => {
    expect(() => adapterOn({ uri: undefined, database: newDatabase() })).toThrow(ConfigError)
    expect(() => adapterOn({ uri: undefined, database: newDatabase() })).toThrow(/BERNARD_RECORDS_MONGODB_URI/)
  })
})
