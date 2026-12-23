import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { AttemptId, FeatureName } from '@bernard/contracts/ids'
import type { RunWriter, Telemetry } from '@bernard/telemetry/telemetry'
import { aRunIdentity } from '@bernard/testing/run-identity'
import { describe, expect, it, onTestFinished, vi } from 'vitest'
import { createBranchTelemetry } from '#cli/adapters/git/run-archive.ts'
import { createSecrets, SecretLeakError } from '#cli/secrets.ts'
import { GITHUB_SECRET, SECRET } from '#cli-test/helpers/fakes/secrets.ts'
import { git } from '#cli-test/helpers/machine/git.ts'
import { project, remoteOf } from '#cli-test/helpers/projects/local-project.ts'

const BRANCH = 'bernard/runs'
const END = JSON.stringify({
  at: '2026-11-01T10:00:00.000Z',
  type: 'run.end',
  status: 'stalled',
  waiting: [],
  done: [],
})

const secrets = createSecrets([{ name: 'DEMO_SECRET', value: SECRET }])
const guard = { redact: secrets.redact, scan: secrets.scan }

function started(root: string): { telemetry: Telemetry; writer: RunWriter } {
  const telemetry = createBranchTelemetry(
    { branch: BRANCH },
    { root, scratch: 'tmp/factory', dir: join(root, 'tmp/factory/runs') },
  )
  const writer = telemetry.start(aRunIdentity())
  writer.machines({ feature: { mermaid: 'graph', definition: {} }, tickets: {} })
  writer.snapshot('feature', { status: 'active', value: 'tickets', context: {} })
  writer.append({ kind: 'trace' }, END)
  writer.append({ kind: 'attempt-log', attempt: AttemptId.parse('01/build-1') }, `read ${SECRET}`)
  return { telemetry, writer }
}

const filesOnBranch = (root: string) => git(remoteOf(root), 'ls-tree', '-r', '--name-only', BRANCH).split('\n')

describe('archiving a run on a branch', () => {
  it('commits the trace, machines and snapshots of the run on the remote, never its attempts', async () => {
    const root = project()
    const { writer } = started(root)

    expect(await writer.archive(guard)).toBe(true)

    expect(filesOnBranch(root)).toEqual([
      `${writer.run}/events.jsonl`,
      `${writer.run}/machines.json`,
      `${writer.run}/run.json`,
      `${writer.run}/snapshots/feature.json`,
    ])
    expect(git(remoteOf(root), 'log', '-1', '--format=%s', BRANCH)).toBe(`run ${writer.run}: invoices stalled`)
  })

  it('commits what changed when the run archives again, and nothing when nothing did', async () => {
    const root = project()
    const { writer } = started(root)
    await writer.archive(guard)
    await writer.archive(guard)
    expect(git(remoteOf(root), 'rev-list', '--count', BRANCH)).toBe('1')

    writer.append({ kind: 'trace' }, JSON.stringify({ type: 'warning', message: 'late' }))
    await writer.archive(guard)

    expect(git(remoteOf(root), 'rev-list', '--count', BRANCH)).toBe('2')
  })

  it('keeps both runs when two workspaces start one in the same second', async () => {
    vi.useFakeTimers({ now: new Date('2026-12-23T08:09:49.368Z'), toFake: ['Date'] })
    onTestFinished(() => void vi.useRealTimers())
    const root = project()
    const [first, second] = ['issue-106', 'issue-107'].map((name) => {
      const writer = createBranchTelemetry(
        { branch: BRANCH },
        { root, scratch: `tmp/${name}`, dir: join(root, 'tmp', name, 'runs') },
      ).start(aRunIdentity({ feature: FeatureName.parse(name) }))
      writer.append({ kind: 'trace' }, END)
      return writer
    })

    await first?.archive(guard)
    await second?.archive(guard)

    const archived = filesOnBranch(root).filter((file) => file.endsWith('/run.json'))
    const features = archived.map((file) => JSON.parse(git(remoteOf(root), 'show', `${BRANCH}:${file}`)).feature)
    expect(features.toSorted()).toEqual(['issue-106', 'issue-107'])
  })

  it('redacts the run’s secrets in the lines it commits', async () => {
    const root = project()
    const { writer } = started(root)
    writer.append({ kind: 'trace' }, JSON.stringify({ type: 'warning', message: `${SECRET} ${GITHUB_SECRET}` }))

    await writer.archive(guard)

    const trace = git(remoteOf(root), 'show', `${BRANCH}:${writer.run}/events.jsonl`)
    expect(trace).toContain('[REDACTED:DEMO_SECRET]')
    expect(trace).toContain('[REDACTED:github-key]')
    expect(trace).not.toContain(SECRET)
    expect(trace).not.toContain(GITHUB_SECRET)
  })

  it('redacts a secret that JSON escapes, and keeps the lines after a cut private key', async () => {
    const root = project()
    const escaped = createSecrets([{ name: 'QUOTED_SECRET', value: 'pass"word\\with\nescapes' }])
    const { writer } = started(root)
    writer.append({ kind: 'trace' }, JSON.stringify({ type: 'warning', message: 'is pass"word\\with\nescapes' }))
    writer.append(
      { kind: 'trace' },
      JSON.stringify({ type: 'warning', message: '-----BEGIN PRIVATE KEY-----\nMIIcut' }),
    )
    writer.append({ kind: 'trace' }, JSON.stringify({ type: 'run.end', status: 'done', waiting: [], done: [] }))

    await writer.archive({ redact: escaped.redact, scan: escaped.scan })

    const trace = git(remoteOf(root), 'show', `${BRANCH}:${writer.run}/events.jsonl`)
    expect(trace).toContain('[REDACTED:QUOTED_SECRET]')
    expect(trace).not.toContain('pass\\"word')
    expect(trace).not.toContain('MIIcut')
    expect(JSON.parse(trace.trim().split('\n').at(-1) ?? '{}')).toMatchObject({ type: 'run.end', status: 'done' })
  })

  it('refuses the commit that would leak a secret the redaction missed, and pushes nothing', async () => {
    const root = project()
    const { writer } = started(root)
    writer.append({ kind: 'trace' }, JSON.stringify({ type: 'warning', message: GITHUB_SECRET }))

    const archived = writer.archive({ redact: (text) => text, scan: secrets.scan })

    await expect(archived).rejects.toBeInstanceOf(SecretLeakError)
    await expect(archived).rejects.not.toThrow(GITHUB_SECRET)
    expect(git(remoteOf(root), 'branch', '--list', BRANCH)).toBe('')
  })

  it('rejects when the remote cannot be reached', async () => {
    const root = project()
    const { writer } = started(root)
    rmSync(remoteOf(root), { recursive: true, force: true })

    await expect(writer.archive(guard)).rejects.toThrow()
  })

  it('rejects a run that wrote nothing to archive', async () => {
    const root = project()
    const { writer } = started(root)
    rmSync(writer.location, { recursive: true, force: true })
    mkdirSync(writer.location, { recursive: true })
    writeFileSync(join(writer.location, 'attempts.log'), '')

    await expect(writer.archive(guard)).rejects.toThrow('holds no trace')
  })
})
