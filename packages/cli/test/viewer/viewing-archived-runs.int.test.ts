import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { jsonlTelemetry } from '@bernard/telemetry/jsonl'
import { aRunIdentity } from '@bernard/testing/run-identity'
import { heard } from '@bernard/testing/waits'
import { describe, expect, it } from 'vitest'
import { createBranchTelemetry } from '#cli/adapters/git/run-archive.ts'
import { findBranchRunArchive } from '#cli/adapters/git/run-archive-reads.ts'
import { followArchive } from '#cli/run/archive.ts'
import { createSecrets } from '#cli/secrets.ts'
import { git } from '#cli-test/helpers/machine/git.ts'
import { project, remoteOf } from '#cli-test/helpers/projects/local-project.ts'

const BRANCH = 'bernard/runs'
const SCRATCH = 'tmp/factory'
const END = JSON.stringify({
  at: '2026-11-01T10:00:00.000Z',
  type: 'run.end',
  status: 'done',
  waiting: [],
  done: [],
})
const START = JSON.stringify({ at: '2026-11-01T09:00:00.000Z', type: 'warning', message: 'started' })

const secrets = createSecrets([])
const guard = { redact: secrets.redact, scan: secrets.scan }

const runsOf = (root: string, folder: string) => join(root, SCRATCH, folder)

async function archived(root: string) {
  const writer = createBranchTelemetry(
    { branch: BRANCH },
    { root, scratch: SCRATCH, dir: runsOf(root, 'writer') },
  ).start(aRunIdentity())
  writer.append({ kind: 'trace' }, START)
  writer.append({ kind: 'trace' }, END)
  await writer.archive(guard)
  return writer.run
}

const restoring = (root: string, folder: string): (() => Promise<void>) => {
  const archive = findBranchRunArchive(
    { type: 'branch', branch: BRANCH },
    { root, scratch: SCRATCH, into: runsOf(root, folder) },
  )
  if (archive === undefined) {
    throw new Error('the branch telemetry has an archive')
  }
  return archive.restore
}

/** Counts the ended passes, so that a test knows when what the first ones did is over. */
function passesOf(restore: () => Promise<void>) {
  let ended = 0
  let onEnded = () => {}
  return {
    restore: async () => {
      try {
        await restore()
      } finally {
        ended += 1
        onEnded()
      }
    },
    several: () =>
      heard(() => ended >= 3, {
        what: () => `3 passes, ${ended} of which ended`,
        subscribe: (changed) => {
          onEnded = changed
          return () => {
            onEnded = () => {}
          }
        },
      }),
  }
}

const traceOf = async (root: string, run: string) =>
  (await jsonlTelemetry(runsOf(root, 'viewer')).read(run, { kind: 'trace' })) ?? []

describe('viewing archived runs', () => {
  it('restores a run archived with its end when its local folder is missing', async () => {
    const root = project()
    const run = await archived(root)

    await restoring(root, 'viewer')()

    const telemetry = jsonlTelemetry(runsOf(root, 'viewer'))
    expect((await telemetry.runs()).map((activity) => activity.run)).toEqual([run])
    expect((await traceOf(root, run)).at(-1)).toContain('"run.end"')
  })

  it('takes the archived trace for a local copy cut before its end, and keeps its attempt logs', async () => {
    const root = project()
    const run = await archived(root)
    await restoring(root, 'viewer')()
    const local = join(runsOf(root, 'viewer'), run)
    writeFileSync(join(local, 'events.jsonl'), `${START}\n`)
    mkdirSync(join(local, 'attempts', '01'), { recursive: true })
    writeFileSync(join(local, 'attempts', '01', 'build-1.log'), 'session log')

    await restoring(root, 'viewer')()

    expect((await traceOf(root, run)).at(-1)).toContain('"run.end"')
    expect(readFileSync(join(local, 'attempts', '01', 'build-1.log'), 'utf8')).toBe('session log')
  })

  it('leaves a local run that wrote its own end untouched', async () => {
    const root = project()
    const run = await archived(root)
    await restoring(root, 'viewer')()
    const events = join(runsOf(root, 'viewer'), run, 'events.jsonl')
    const own = `${START}\n${END.replace('done', 'failed')}\n`
    writeFileSync(events, own)

    await restoring(root, 'viewer')()

    expect(readFileSync(events, 'utf8')).toBe(own)
  })

  it('reads nothing and does not fail when the remote has no archive branch yet', async () => {
    const root = project()
    const warnings: string[] = []

    const { restore, several } = passesOf(restoring(root, 'viewer'))
    const stop = followArchive(restore, {
      warn: (line) => warnings.push(line),
      say: () => {},
      every: 20,
    })
    await several()
    stop()

    expect(warnings).toEqual([])
    expect(git(remoteOf(root), 'branch', '--list', BRANCH)).toBe('')
  })

  it('warns once when the remote cannot be reached, however many passes follow', async () => {
    const root = project()
    await archived(root)
    rmSync(remoteOf(root), { recursive: true, force: true })
    const warnings: string[] = []

    const { restore, several } = passesOf(restoring(root, 'viewer'))
    const stop = followArchive(restore, {
      warn: (line) => warnings.push(line),
      say: () => {},
      every: 20,
    })
    await several()
    stop()

    expect(warnings).toHaveLength(1)
    expect(warnings[0]).toContain('the archived runs are not restored')
  })
})
