import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { type BranchNaming, branchNamingOf, DEFAULT_BRANCH_NAMING } from '@bernard/contracts/branch-naming'
import { BranchName } from '@bernard/contracts/ids'
import type { HarnessDriver } from '@bernard/orchestrator/ports'
import { jsonlTelemetry } from '@bernard/telemetry/jsonl'
import { id } from '@bernard/testing/ids'
import { aRunIdentity } from '@bernard/testing/run-identity'
import { aLaunch, aStepRequest } from '@bernard/testing/step'
import { describe, expect, it } from 'vitest'
import { tmux } from '#cli/adapters/tmux/supervisor.ts'
import type { Exec } from '#cli/process.ts'
import { readTar } from '#cli/records/tar.ts'
import { none } from '#cli/runners/none.ts'
import type { RunnerEvent } from '#cli/runners/runner.ts'
import type { ShellOptions } from '#cli/runners/shell.ts'
import { createSecrets } from '#cli/secrets.ts'
import { createGitRunner, type Place } from './git.ts'

const driver: HarnessDriver = {
  command: () => [],
  model: () => undefined,
  effort: () => undefined,
  environment: () => ({}),
  answer: () => ({ outcome: { result: 'passed', openQuestions: [] }, handoff: {} }),
  readable: () => ({}),
}

const done = (override: Partial<Exec> = {}): Exec => ({
  code: 0,
  stdout: '',
  stderr: '',
  timedOut: false,
  ...override,
})

function runnerOn(
  shell: (script: string, options?: ShellOptions) => Exec,
  naming: BranchNaming = DEFAULT_BRANCH_NAMING,
) {
  const timeouts: (number | undefined)[] = []
  const scripts: string[] = []
  const events: RunnerEvent[] = []
  const place: Place = {
    name: ({ ticket }) => (ticket === undefined ? 'invoices' : `invoices-${ticket}`),
    prepare: async () => {},
    shell: async (_owner, { script, ...options }) => {
      timeouts.push(options.timeout)
      scripts.push(script)
      return shell(script, options)
    },
    supervisor: async () => none,
    supervisors: { none, tmux },
    ticketBranches: 'local',
    runner: 'local',
    release: async () => {},
    park: async () => {},
    releaseFeature: async () => {},
    discard: async () => {},
  }
  const runner = createGitRunner(place, {
    naming,
    driver,
    launchOf: () => aLaunch(),
    telemetry: jsonlTelemetry(join(tmpdir(), 'git-test-runs')).start(aRunIdentity()),
    features: 'docs/features',
    root: '/tmp',
    scratch: 'tmp/factory',
    env: {},
    secrets: createSecrets([]),
    onEvent: (event) => events.push(event),
    onFatal: () => {},
  })
  const workingCopy = runner.workingCopy
  if (!workingCopy) {
    throw new Error('no working copy')
  }
  return { runner, workingCopy, timeouts, scripts, events }
}

const request = aStepRequest()

function savingShell() {
  const files = new Map<string, string>()
  return (script: string) => {
    const [, saved, savedTo] = /echo '([^']*)' > '([^']*)'/.exec(script) ?? []
    if (saved !== undefined && savedTo !== undefined) {
      files.set(savedTo, saved)
      return done()
    }
    const [, read] = /cat -- '([^']*)'/.exec(script) ?? []
    if (read !== undefined) {
      return done({ stdout: `${files.get(read) ?? ''}\n` })
    }
    return done({ stdout: 'taken\n' })
  }
}

describe('the git runner’s working copy', () => {
  it('runs changedSince and restore under the timeout the caller passes, and the other scripts under five minutes', async () => {
    const { workingCopy, timeouts, scripts } = runnerOn(() => done({ stdout: 'abc\n' }))

    await workingCopy.checkpoint(request)
    await workingCopy.changedSince(request, { checkpoint: 'abc', timeout: 60_000 })
    await workingCopy.restore(request, { checkpoint: 'abc', paths: ['a.ts'], timeout: 60_000 })
    await workingCopy.holdsCheckpoint(request, 'abc')
    await workingCopy.changedSince(request, { checkpoint: 'abc' })

    expect(scripts.map((script) => script.match(/^timeout .*?s(?= bash)/m)?.[0])).toEqual([
      'timeout -s TERM -k 5s 300s',
      'timeout -s TERM -k 5s 60s',
      'timeout -s TERM -k 5s 60s',
      'timeout -s TERM -k 5s 300s',
      'timeout -s TERM -k 5s 300s',
    ])
    expect(timeouts).toEqual([310_000, 70_000, 70_000, 310_000, 310_000])
  })

  it('lists each changed file by its name as it is on disk', async () => {
    const { workingCopy } = runnerOn(() => done({ stdout: 'docs/café.md\0a"b.txt\0a\nb.txt\0' }))

    expect(await workingCopy.changedSince(request, { checkpoint: 'abc' })).toEqual([
      'docs/café.md',
      'a"b.txt',
      'a\nb.txt',
    ])
  })

  it('ends each script with a line no file name can foresee', async () => {
    const { workingCopy, scripts } = runnerOn(() => done())

    await workingCopy.changedSince(request, { checkpoint: 'abc' })
    await workingCopy.changedSince(request, { checkpoint: 'abc' })

    const [first, second] = scripts.map((script) => /<<'([\w-]+)'/.exec(script)?.[1])
    expect(first).toBeDefined()
    expect(first).not.toBe(second)
  })

  it('treats the exit of the script’s own timeout as a timeout', async () => {
    const { workingCopy } = runnerOn(() => done({ code: 124 }))

    await expect(workingCopy.changedSince(request, { checkpoint: 'abc', timeout: 60_000 })).rejects.toThrow(
      'timed out after 1 min',
    )
  })

  it('treats the kill after the script ignored the termination as a timeout', async () => {
    const { workingCopy } = runnerOn(() => done({ code: 137 }))

    await expect(workingCopy.changedSince(request, { checkpoint: 'abc', timeout: 60_000 })).rejects.toThrow(
      'timed out after 1 min',
    )
  })

  it('names the actual timeout in seconds up to a minute', async () => {
    const { workingCopy } = runnerOn(() => done({ timedOut: true }))

    await expect(workingCopy.changedSince(request, { checkpoint: 'abc', timeout: 60_000 })).rejects.toThrow(
      'timed out after 1 min',
    )
    await expect(workingCopy.restore(request, { checkpoint: 'abc', paths: ['a.ts'], timeout: 5_000 })).rejects.toThrow(
      'timed out after 5 s',
    )
  })

  it('names a timeout of minutes in minutes', async () => {
    const { workingCopy } = runnerOn(() => done({ timedOut: true }))

    await expect(workingCopy.changedSince(request, { checkpoint: 'abc' })).rejects.toThrow('timed out after 5 min')
  })

  it.each([
    { title: 'true on 0', exec: done({ stdout: '0\n' }), expected: true },
    { title: 'false on 1', exec: done({ stdout: '1\n' }), expected: false },
  ])('answers holdsCheckpoint $title', async ({ exec, expected }) => {
    await expect(runnerOn(() => exec).workingCopy.holdsCheckpoint(request, 'abc')).resolves.toBe(expected)
  })

  it('throws from holdsCheckpoint on a git failure', async () => {
    const { workingCopy } = runnerOn(() => done({ code: 128, stderr: 'fatal: not a git repository' }))

    await expect(workingCopy.holdsCheckpoint(request, 'abc')).rejects.toThrow('failed: fatal: not a git repository')
  })

  it('throws from holdsCheckpoint on a timeout', async () => {
    const { workingCopy } = runnerOn(() => done({ timedOut: true }))

    await expect(workingCopy.holdsCheckpoint(request, 'abc')).rejects.toThrow('timed out')
  })

  it('traces the checkpoint, the scope check and the restore as the orchestrator’s work, each by its kind', async () => {
    const { workingCopy, events } = runnerOn(() => done({ stdout: 'abc\n' }))

    await workingCopy.checkpoint(request)
    await workingCopy.changedSince(request, { checkpoint: 'abc' })
    await workingCopy.restore(request, { checkpoint: 'abc', paths: ['a.ts'] })

    expect(events.flatMap((event) => (event.type === 'work.end' ? [event.kind] : []))).toEqual([
      'prepare',
      'checkpoint',
      'scope-check',
      'restore',
    ])
  })
  it('keeps a given checkpoint as the step’s own without taking one, so a rejoin of the step finds it', async () => {
    const { workingCopy, scripts } = runnerOn(savingShell())

    await expect(workingCopy.checkpoint(request, { given: 'shared' })).resolves.toBe('shared')
    expect(scripts.some((script) => script.includes('commit-tree'))).toBe(false)
    await expect(workingCopy.checkpoint(request, { rejoin: true })).resolves.toBe('shared')
  })

  it('reads the checkpoint saved when the step started, not the given one, on a rejoin', async () => {
    const { workingCopy } = runnerOn(savingShell())

    await workingCopy.checkpoint(request, { given: 'first' })

    await expect(workingCopy.checkpoint(request, { rejoin: true, given: 'second' })).resolves.toBe('first')
  })

  it('traces no checkpoint for a step that keeps a given one', async () => {
    const { workingCopy, events } = runnerOn(savingShell())

    await workingCopy.checkpoint(request, { given: 'shared' })

    expect(events.flatMap((event) => (event.type === 'work.end' ? [event.kind] : []))).toEqual(['prepare', 'other'])
  })

  it.runIf(process.platform === 'darwin')(
    'packs an attempt’s files without the `._` files macOS makes of their extended attributes',
    async () => {
      const dir = 'docs/features/x/.pipeline/01/implement-1'
      const cwd = mkdtempSync(join(tmpdir(), 'bernard-pack-'))
      execFileSync('git', ['init', '-q'], { cwd })
      mkdirSync(join(cwd, dir), { recursive: true })
      writeFileSync(join(cwd, dir, 'handoff.json'), '{}')
      execFileSync('xattr', ['-w', 'com.example.tag', 'tagged', join(cwd, dir, 'handoff.json')])
      const { runner } = runnerOn((script) =>
        done({ stdout: execFileSync('bash', ['-c', script], { cwd, encoding: 'utf8' }) }),
      )

      const packed = await runner.packFiles({ feature: id.FEATURE, ticket: id.FIRST_TICKET }, dir)

      expect(readTar(Buffer.from(packed, 'base64')).map(({ path }) => path)).toEqual([`${dir}/handoff.json`])
    },
  )

  it('traces the packing of an attempt’s files as the orchestrator’s work, in the working copy of its owner', async () => {
    const { runner, events } = runnerOn(() => done({ stdout: 'dGFy' }))

    await runner.packFiles({ feature: id.FEATURE, ticket: id.FIRST_TICKET }, 'docs/features/x/.pipeline/01/implement-1')

    expect(
      events.flatMap((event) =>
        event.type === 'work.queued' && event.kind === 'record' ? [`${event.where} ${event.ticket}`] : [],
      ),
    ).toEqual(['invoices-01 01'])
  })
})

describe('the git runner of a project that names its branches', () => {
  const naming = branchNamingOf({ feature: 'feature/{feature}_{slug}', ticket: 'feat/{feature}.{ticket}' })
  const owner = { feature: id.FEATURE, ticket: id.FIRST_TICKET }
  const base = BranchName.parse('feature/invoices_pay')
  const shell = (script: string) =>
    done({ stdout: script.includes('git branch --show-current') ? 'feature/invoices_pay\n' : 'yes\n' })

  it('discards a ticket on its configured branch', async () => {
    const { runner, scripts } = runnerOn(shell, naming)

    await runner.discard(owner, BranchName.parse('develop'))

    expect(scripts.at(-1)).toContain(`"$base:refs/heads/"'feat/invoices.01'`)
    expect(scripts.join('\n')).not.toContain('ticket/')
  })

  it('releases a landed ticket by deleting its configured branch', async () => {
    const { runner, scripts } = runnerOn(shell, naming)

    await runner.release(owner, { landed: true })

    expect(scripts.at(-1)).toContain(`git push -q origin --delete 'feat/invoices.01'`)
  })

  it('restarts a feature only from a branch of the configured prefixes', async () => {
    const { runner, scripts } = runnerOn(shell, naming)

    await runner.restartFeature(id.FEATURE, base)

    expect(scripts.join('\n')).toContain(`in 'feature/invoices'|'feature/invoices_'*|'feat/invoices.'*)`)
    expect(scripts.join('\n')).not.toContain('ticket/')
  })
})
