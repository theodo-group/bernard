import { spawnSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tempFolder } from '@bernard/testing/temp-folder'
import { waiting } from '@bernard/testing/waits'
import { MongoClient } from 'mongodb'
import { MongoMemoryReplSet } from 'mongodb-memory-server'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { bin, jiraGitProject, runOnJira } from '#cli-test/helpers/projects/bin-fixtures.ts'

const issueWith = (text: string) => ({
  key: 'DATA-12',
  summary: 'Export invoices',
  description: {
    type: 'doc',
    version: 1,
    content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
  },
})

// biome-ignore lint/style/noProcessEnv: the run finds git on the machine's PATH
const { PATH = '', HOME = '' } = process.env
const machine = { PATH, HOME, GH_TOKEN: 'not used before a session' }
const REQUEST = {
  feature: 'optimise-2026-11-17',
  step: 'scope',
  attempt: 1,
  branch: 'main',
  baseBranch: 'main',
  command: 'bernard optimise scope',
  timeout: 60000,
}
const RECORDS = `{ type: 'mongodb', database: 'bernard' }`

let replSet: MongoMemoryReplSet
let client: MongoClient

beforeAll(async () => {
  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } })
  client = await new MongoClient(replSet.getUri()).connect()
})

afterAll(async () => {
  await client.close()
  await replSet.stop()
})

describe('bernard with the records in mongodb', () => {
  it('refuses to run, naming the variable, when the connection string is not in the environment', async () => {
    const cwd = jiraGitProject('main', RECORDS)

    const { status, stderr } = await runOnJira(cwd, { key: 'DATA-12', issue: issueWith('Export.'), machine })

    expect(status).not.toBe(0)
    expect(stderr).toContain('BERNARD_RECORDS_MONGODB_URI')
  })

  it('reports the missing connection string by its name for `bernard resume`', async () => {
    const cwd = jiraGitProject('main', RECORDS)

    const { status, stderr } = await runOnJira(cwd, { key: 'DATA-12', command: 'resume', machine })

    expect(status).not.toBe(0)
    expect(stderr).toContain('BERNARD_RECORDS_MONGODB_URI')
  })

  it.each([['status'], ['optimise', 'digest'], ['optimise', 'scope']])(
    'reports the missing connection string by its name for `bernard %s`',
    (...args) => {
      const cwd = jiraGitProject('main', RECORDS)
      const request = join(tempFolder('factory-request-'), 'request.json')
      writeFileSync(request, JSON.stringify(REQUEST))

      const { status, stderr } = spawnSync(process.execPath, [bin, ...args, '--cwd', cwd], {
        env: { ...machine, BERNARD_REQUEST: request },
        encoding: 'utf8',
      })

      expect(status).not.toBe(0)
      expect(stderr).toContain('BERNARD_RECORDS_MONGODB_URI')
    },
  )

  it('stores the start line in the database and redacts the connection string from it, though no overlay declares it', async ({
    onTestFinished,
  }) => {
    const cwd = jiraGitProject('main', RECORDS)
    const uri = replSet.getUri()
    const records = client.db('bernard').collection('records')
    const changes = records.watch()
    onTestFinished(() => changes.close())
    // WARNING: a change stream opens at its first read: opened here, it misses no change of the run.
    await changes.tryNext()

    const { stderr } = await runOnJira(cwd, {
      key: 'DATA-12',
      issue: issueWith(`Connect with ${uri}.`),
      machine: { ...machine, BERNARD_RECORDS_MONGODB_URI: uri },
      until: 'feature data-12: run',
    })

    const stored = () => records.find({ feature: 'data-12', ticket: null }).toArray()
    await waiting(
      () => `the start line in the database:\n${stderr}`,
      async () => {
        while (!(await stored()).some(({ line }) => line.kind === 'start')) {
          await changes.next()
        }
      },
    )
    const lines = JSON.stringify(await stored())
    expect(lines).toContain('Connect with [REDACTED:BERNARD_RECORDS_MONGODB_URI].')
    expect(lines).not.toContain(uri)
  })

  it('ends `bernard status` once it has printed the features of the database', () => {
    const cwd = jiraGitProject('main', RECORDS)

    const { status, signal, stderr } = spawnSync(process.execPath, [bin, 'status', '--cwd', cwd], {
      env: { ...machine, BERNARD_RECORDS_MONGODB_URI: replSet.getUri() },
      encoding: 'utf8',
      timeout: 60_000,
    })

    expect({ status, signal }, stderr).toEqual({ status: 0, signal: null })
  })

  it('reports a feature with no record without naming a branch of the records', () => {
    const cwd = jiraGitProject('main', RECORDS)

    const { status, stderr } = spawnSync(process.execPath, [bin, 'status', 'unknown-feature', '--cwd', cwd], {
      env: { ...machine, BERNARD_RECORDS_MONGODB_URI: replSet.getUri() },
      encoding: 'utf8',
    })

    expect(status).not.toBe(0)
    expect(stderr).toContain('feature unknown-feature has no record')
    expect(stderr).not.toContain(' on origin/')
  })
})
