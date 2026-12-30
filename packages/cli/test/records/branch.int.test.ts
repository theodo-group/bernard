import { execFileSync } from 'node:child_process'
import { chmodSync, existsSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { FeatureName } from '@bernard/contracts/ids'
import type { RecordOwner } from '@bernard/orchestrator/record/layout'
import { id } from '@bernard/testing/ids'
import { describe, expect, it } from 'vitest'
import { cloneSources, clonesDir, createBranchRecordReads, readsOver } from '#cli/adapters/git/record-reads.ts'
import { createBranchRecords } from '#cli/adapters/git/records.ts'
import { fetchRecords } from '#cli/adapters/git/remote.ts'
import { RecordError } from '#cli/records/records.ts'
import { createSecrets } from '#cli/secrets.ts'
import { SECRET } from '#cli-test/helpers/fakes/secrets.ts'
import { git } from '#cli-test/helpers/machine/git.ts'
import { project } from '#cli-test/helpers/projects/local-project.ts'
import { filesOf } from '#cli-test/helpers/records/record-files.ts'
import {
  attemptsOf,
  describeRecordsPort,
  feature,
  featureOwner,
  first,
  other,
  type RecordsPortSetup,
  result,
  second,
  step,
} from '#cli-test/helpers/suites/records-contract.ts'

const BRANCH = 'bernard/records'
function adapterOn(
  root: string,
  { onFatal = () => {}, secret = { name: 'TOKEN', value: SECRET } }: Partial<RecordsPortSetup> = {},
) {
  return createBranchRecords(
    { branch: BRANCH },
    {
      root,
      scratch: 'tmp/factory',
      features: 'docs/features',
      secrets: createSecrets([secret]),
      env: {},
      onFatal,
    },
  )
}

const originOf = (root: string) => git(root, 'remote', 'get-url', 'origin')

const tree = (root: string) => git(originOf(root), 'ls-tree', '-r', '--name-only', BRANCH).split('\n')

const logOnRemote = (root: string, owner: RecordOwner) =>
  git(
    originOf(root),
    'show',
    `${BRANCH}:docs/features/${owner.feature}/.pipeline/${owner.ticket ?? 'feature'}/log.jsonl`,
  )

const rejectPushes = (root: string) => {
  const hook = join(originOf(root), 'hooks/pre-receive')
  writeFileSync(hook, '#!/bin/sh\necho "records are closed" >&2\nexit 1\n')
  chmodSync(hook, 0o755)
  return () => execFileSync('rm', [hook])
}

describeRecordsPort('a branch', async ({ onFatal, secret }) => {
  const root = project()
  return {
    records: adapterOn(root, { onFatal, secret }),
    failWrites: () => void rejectPushes(root),
    writeError: /a record was committed but not pushed/,
    stored: async (owner) => logOnRemote(root, owner),
    paths: async () => {
      try {
        return tree(root)
      } catch {
        return []
      }
    },
  }
})

describe('the records on a branch', () => {
  it('commits a line and the files of its attempt to the branch of the remote, with the message of the record', async () => {
    const root = project()
    const records = adapterOn(root)
    const line = result(1)

    await records.append(first, {
      line,
      files: filesOf({ 'docs/features/demo/.pipeline/01/implement-1/handoff.json': '{"summary":"ok"}' }),
    })
    await records.append(featureOwner, { line: result(2) })
    await records.settled()

    expect(tree(root)).toEqual([
      'docs/features/demo/.pipeline/01/implement-1/handoff.json',
      'docs/features/demo/.pipeline/01/log.jsonl',
      'docs/features/demo/.pipeline/feature/log.jsonl',
    ])
    expect(git(originOf(root), 'log', '--format=%s', BRANCH).split('\n')).toEqual([
      'chore(pipeline): record implement #2',
      'chore(pipeline): record implement #1 of ticket 01',
    ])
    expect(git(root, 'branch', '--list', BRANCH)).toBe('')
  })

  it('fetches, rebases and pushes again when the branch moved, even from a branch with a root of its own', async () => {
    const root = project()
    const elsewhere = project()
    git(elsewhere, 'remote', 'set-url', 'origin', originOf(root))
    const reopen = rejectPushes(root)
    const mine = adapterOn(root)
    await mine.append({ feature: other }, { line: result(1) })
    await expect(mine.settled()).rejects.toThrow('a record was committed but not pushed')
    reopen()
    const theirs = adapterOn(elsewhere)
    await theirs.append(first, { line: result(1) })
    await theirs.settled()

    await mine.append({ feature: other }, { line: result(2) })
    await mine.settled()

    expect(tree(root)).toEqual([
      'docs/features/demo/.pipeline/01/log.jsonl',
      'docs/features/invoices/.pipeline/feature/log.jsonl',
    ])
    expect(logOnRemote(root, { feature: other }).trim().split('\n')).toHaveLength(2)
  })

  it('rebases the unpushed records of a clone on the remote’s when another machine moved the branch', async () => {
    const root = project()
    const elsewhere = project()
    git(elsewhere, 'remote', 'set-url', 'origin', originOf(root))
    const seed = adapterOn(root)
    await seed.append(first, { line: result(1) })
    await seed.settled()
    const reopen = rejectPushes(root)
    const stuck = adapterOn(root)
    await stuck.append(second, { line: result(1) })
    await expect(stuck.settled()).rejects.toThrow('a record was committed but not pushed')
    reopen()
    const theirs = adapterOn(elsewhere)
    await theirs.append(first, { line: result(2) })
    await theirs.settled()

    const resumed = adapterOn(root)
    await resumed.append(second, { line: result(2) })
    await resumed.settled()

    expect(logOnRemote(root, first).trim().split('\n')).toHaveLength(2)
    expect(logOnRemote(root, second).trim().split('\n')).toHaveLength(2)
  })

  it('keeps the unpushed records of a clone that is ahead of a remote that did not move', async () => {
    const root = project()
    const stuck = adapterOn(root)
    await stuck.append(first, { line: result(1) })
    await stuck.settled()
    const reopen = rejectPushes(root)
    await stuck.append(first, { line: result(2) })
    await expect(stuck.settled()).rejects.toThrow('a record was committed but not pushed')
    reopen()

    const resumed = adapterOn(root)
    await resumed.append(first, { line: result(3) })
    await resumed.settled()

    expect(attemptsOf(logOnRemote(root, first))).toEqual([1, 2, 3])
  })

  it('commits the next line of a clone whose last process was killed in the middle of a commit', async () => {
    const root = project()
    const killed = adapterOn(root)
    await killed.append(first, { line: result(1) })
    await killed.settled()
    const gitFolder = join(root, 'tmp/factory/records', feature, '.git')
    for (const lock of ['HEAD.lock', 'index.lock', `refs/heads/${BRANCH}.lock`, `refs/remotes/origin/${BRANCH}.lock`]) {
      writeFileSync(join(gitFolder, lock), '')
    }

    const resumed = adapterOn(root)
    await resumed.append(first, { line: result(2) })
    await resumed.settled()

    expect(attemptsOf(logOnRemote(root, first))).toEqual([1, 2])
  })

  it('aborts the rebase of a push whose retry conflicts, and still commits the next line', async () => {
    const root = project()
    const elsewhere = project()
    git(elsewhere, 'remote', 'set-url', 'origin', originOf(root))
    const mine = adapterOn(root)
    await mine.append(first, { line: result(1) })
    await mine.settled()
    const theirs = adapterOn(elsewhere)
    await theirs.append(first, { line: result(2, 'theirs') })
    await theirs.settled()

    await mine.append(first, { line: result(2, 'mine') })
    await expect(mine.settled()).rejects.toThrow('a record was committed but not pushed')
    await mine.append(first, { line: result(3) })

    const clone = join(root, 'tmp/factory/records', feature)
    expect(existsSync(join(clone, '.git/rebase-merge'))).toBe(false)
    expect(git(clone, 'log', '-1', '--format=%s')).toBe('chore(pipeline): record implement #3 of ticket 01')
  })

  it('refuses a write when the unpushed records of a clone conflict with the remote’s', async () => {
    const root = project()
    const elsewhere = project()
    git(elsewhere, 'remote', 'set-url', 'origin', originOf(root))
    const seed = adapterOn(root)
    await seed.append(first, { line: result(1) })
    await seed.settled()
    const reopen = rejectPushes(root)
    const stuck = adapterOn(root)
    await stuck.append(first, { line: result(2, 'mine') })
    await expect(stuck.settled()).rejects.toThrow('a record was committed but not pushed')
    reopen()
    const theirs = adapterOn(elsewhere)
    await theirs.append(first, { line: result(2, 'theirs') })
    await theirs.settled()

    await expect(adapterOn(root).append(first, { line: result(3) })).rejects.toThrow(RecordError)
  })

  it('keeps the records of another feature when it clears a feature after the remote moved', async () => {
    const root = project()
    const elsewhere = project()
    git(elsewhere, 'remote', 'set-url', 'origin', originOf(root))
    const mine = adapterOn(root)
    await mine.append(first, { line: result(1) })
    await mine.settled()
    const theirs = adapterOn(elsewhere)
    await theirs.append({ feature: other }, { line: result(1) })
    await theirs.settled()

    const resumed = adapterOn(root)
    await resumed.clear(feature)
    await resumed.settled()

    expect(tree(root)).toEqual(['docs/features/invoices/.pipeline/feature/log.jsonl'])
  })

  it('extracts only the files of the record directory of the owner', async () => {
    const root = project()
    const records = adapterOn(root)

    await expect(
      records.append(first, {
        line: result(1),
        files: filesOf({
          'docs/features/demo/.pipeline/01/implement-1/handoff.json': '{}',
          '.git/hooks/pre-push': '#!/bin/sh\n',
        }),
      }),
    ).resolves.toBeUndefined()
    await records.settled()

    expect(tree(root)).toEqual([
      'docs/features/demo/.pipeline/01/implement-1/handoff.json',
      'docs/features/demo/.pipeline/01/log.jsonl',
    ])
    expect(existsSync(join(root, 'tmp/factory/records', feature, '.git/hooks/pre-push'))).toBe(false)
  })

  it('fails at once with the message of git when the remote refuses a push that is not about a moved branch', async () => {
    const root = project()
    rejectPushes(root)
    const records = adapterOn(root)

    await records.append(first, { line: result(1) })

    await expect(records.settled()).rejects.toThrow(/a record was committed but not pushed.*records are closed/s)
  })

  describe('without a remote', () => {
    it('commits on this machine, reads from the local branch and has nothing to push', async () => {
      const root = project()
      git(root, 'remote', 'remove', 'origin')
      const records = adapterOn(root)

      await records.append(first, { line: result(1) })
      await records.append(featureOwner, { line: result(1) })
      await records.settled()

      expect((await records.read(first))?.trim().split('\n')).toHaveLength(1)
      expect(await records.tickets(feature)).toEqual([id.FIRST_TICKET])
      expect(await records.features()).toEqual([feature])
    })

    it('reads the clones of this machine for a command that only reads, which makes none', async () => {
      const root = project()
      git(root, 'remote', 'remove', 'origin')
      const records = adapterOn(root)
      await records.append(first, { line: result(1) })
      await records.append(featureOwner, { line: result(1) })

      const reads = createBranchRecordReads(
        { branch: BRANCH },
        { root, scratch: 'tmp/factory', features: 'docs/features' },
      )

      expect((await reads.read(first))?.trim().split('\n')).toHaveLength(1)
      expect(await reads.tickets(feature)).toEqual([id.FIRST_TICKET])
      expect(await reads.features()).toEqual([feature])
    })

    it('clears a feature on this machine, with nothing to push', async () => {
      const root = project()
      git(root, 'remote', 'remove', 'origin')
      const records = adapterOn(root)
      await records.append(first, { line: result(1) })

      await records.clear(feature)

      await expect(records.settled()).resolves.toBeUndefined()
      expect(await records.read(first)).toBeUndefined()
    })
  })

  describe('the reads', () => {
    it('returns the local copy when it is ahead of the remote, and the remote copy of a feature with no clone here', async () => {
      const root = project()
      const records = adapterOn(root)
      await records.append(first, { line: result(1) })
      await records.settled()
      const reopen = rejectPushes(root)
      await records.append(first, { line: result(2) })
      await expect(records.settled()).rejects.toThrow()
      const elsewhere = project()
      git(elsewhere, 'remote', 'set-url', 'origin', originOf(root))

      expect((await records.read(first))?.trim().split('\n')).toHaveLength(2)
      expect((await adapterOn(elsewhere).read(first))?.trim().split('\n')).toHaveLength(1)
      reopen()
    })

    it('returns the remote copy when another machine pushed lines the clone here does not hold', async () => {
      const root = project()
      const elsewhere = project()
      git(elsewhere, 'remote', 'set-url', 'origin', originOf(root))
      const mine = adapterOn(root)
      await mine.append(first, { line: result(1) })
      await mine.settled()
      const theirs = adapterOn(elsewhere)
      await theirs.append(first, { line: result(2) })
      await theirs.settled()

      expect(attemptsOf(await adapterOn(root).read(first))).toEqual([1, 2])
    })

    it('returns the remote copy, never the longer clone here, once another machine cleared the feature and started it again', async () => {
      const root = project()
      const elsewhere = project()
      git(elsewhere, 'remote', 'set-url', 'origin', originOf(root))
      const mine = adapterOn(root)
      for (const attempt of [1, 2, 3]) {
        await mine.append(first, { line: result(attempt) })
      }
      await mine.settled()
      const theirs = adapterOn(elsewhere)
      await theirs.clear(feature)
      await theirs.append(first, { line: result(7) })
      await theirs.settled()

      expect(attemptsOf(await adapterOn(root).read(first))).toEqual([7])
    })

    it('reads nothing of a clone here once another machine cleared the feature', async () => {
      const root = project()
      const elsewhere = project()
      git(elsewhere, 'remote', 'set-url', 'origin', originOf(root))
      const mine = adapterOn(root)
      await mine.append(first, {
        line: result(1),
        files: filesOf({ 'docs/features/demo/.pipeline/01/implement-1/handoff.json': '{"a":1}' }),
      })
      await mine.append(featureOwner, { line: result(1) })
      await mine.settled()
      const theirs = adapterOn(elsewhere)
      await theirs.clear(feature)
      await theirs.settled()
      const reads = adapterOn(root)

      expect(await reads.read(first)).toBeUndefined()
      expect(await reads.tickets(feature)).toEqual([])
      expect(await reads.features()).toEqual([])
      expect(await reads.all()).toEqual([])
      expect(await reads.readAttempt(first, { step, attempt: 1 })).toBe('')
    })

    it('reads nothing of a clone here that another machine cleared, for a command that only reads', async () => {
      const root = project()
      const elsewhere = project()
      git(elsewhere, 'remote', 'set-url', 'origin', originOf(root))
      const mine = adapterOn(root)
      await mine.append(first, { line: result(1) })
      await mine.append(featureOwner, { line: result(1) })
      await mine.settled()
      await adapterOn(elsewhere).clear(feature)

      const reads = createBranchRecordReads(
        { branch: BRANCH },
        { root, scratch: 'tmp/factory', features: 'docs/features' },
      )

      expect(await reads.read(first)).toBeUndefined()
      expect(await reads.features()).toEqual([])
    })

    it('reads what a clone here pushed after the remote was fetched, as no one cleared it', async () => {
      const root = project()
      const records = adapterOn(root)
      await records.append({ feature: other }, { line: result(1) })
      await records.settled()
      let pushed = false
      const reads = readsOver(
        { features: 'docs/features', branch: BRANCH },
        {
          remote: async () => {
            const fetched = await fetchRecords(root, BRANCH)
            if (!pushed) {
              pushed = true
              await records.append(first, {
                line: result(1),
                files: filesOf({ 'docs/features/demo/.pipeline/01/implement-1/handoff.json': '{"a":1}' }),
              })
              await records.settled()
            }
            return fetched
          },
          local: () => cloneSources(clonesDir(root, 'tmp/factory'), { branch: BRANCH }),
        },
      )

      expect(await reads.readAttempt(first, { step, attempt: 1 })).toBe('{"a":1}')
      expect(attemptsOf(await reads.read(first))).toEqual([1])
    })

    it('reads no line of a clone ahead of a log another machine cleared', async () => {
      const root = project()
      const elsewhere = project()
      git(elsewhere, 'remote', 'set-url', 'origin', originOf(root))
      const mine = adapterOn(root)
      await mine.append(first, { line: result(1) })
      await mine.settled()
      const reopen = rejectPushes(root)
      await mine.append(first, { line: result(2) })
      await expect(mine.settled()).rejects.toThrow()
      reopen()
      const theirs = adapterOn(elsewhere)
      await theirs.clear(feature)
      await theirs.settled()

      expect(await adapterOn(root).read(first)).toBeUndefined()
      expect(await adapterOn(root).tickets(feature)).toEqual([])
    })

    it.each([
      ['on a branch the remote holds', async () => {}],
      [
        'after the feature was cleared',
        async (records: ReturnType<typeof adapterOn>) => {
          await records.append(featureOwner, { line: result(1) })
          await records.clear(feature)
        },
      ],
    ])('reads the records of this machine whose push never landed, %s', async (_, before) => {
      const root = project()
      const records = adapterOn(root)
      await records.append({ feature: other }, { line: result(1) })
      await before(records)
      await records.settled()
      const reopen = rejectPushes(root)
      await records.append(featureOwner, { line: result(1) })
      await records.append(first, { line: result(1) })
      await expect(records.settled()).rejects.toThrow()
      reopen()

      expect(attemptsOf(await adapterOn(root).read(featureOwner))).toEqual([1])
      expect(await adapterOn(root).tickets(feature)).toEqual([id.FIRST_TICKET])
      expect((await adapterOn(root).features()).sort()).toEqual([feature, other])
    })

    it('reads several logs at once, without their fetches racing for the same ref', async () => {
      const root = project()
      const records = adapterOn(root)
      await records.append(first, { line: result(1) })
      await records.append(second, { line: result(1) })
      await records.settled()
      const elsewhere = project()
      git(elsewhere, 'remote', 'set-url', 'origin', originOf(root))
      const reads = adapterOn(elsewhere)

      const logs = await Promise.all([first, second, first, second].map((owner) => reads.read(owner)))

      expect(logs.map(attemptsOf)).toEqual([[1], [1], [1], [1]])
    })

    it('reads the features, tickets, logs and handoffs of the remote from a machine with no clone', async () => {
      const root = project()
      const records = adapterOn(root)
      await records.append(first, {
        line: result(1),
        files: filesOf({ 'docs/features/demo/.pipeline/01/implement-1/handoff.json': '{"a":1}' }),
      })
      await records.append(featureOwner, { line: result(1) })
      await records.append({ feature: other }, { line: result(1) })
      await records.append({ feature: FeatureName.parse('ticketsonly'), ticket: id.FIRST_TICKET }, { line: result(1) })
      await records.settled()
      const elsewhere = project()
      git(elsewhere, 'remote', 'set-url', 'origin', originOf(root))
      const reads = adapterOn(elsewhere)

      expect((await reads.features()).sort()).toEqual([feature, other])
      expect(await reads.tickets(feature)).toEqual([id.FIRST_TICKET])
      expect(
        (await reads.all()).map(({ feature, record }) => [feature, record.trim().split('\n').length]).sort(),
      ).toEqual([
        [feature, 1],
        [other, 1],
      ])
      expect(await reads.readAttempt(first, { step, attempt: 1 })).toBe('{"a":1}')
      expect(await reads.readAttempt(first, { step, attempt: 2 })).toBe('')
      expect(await reads.read({ feature: FeatureName.parse('nothing') })).toBeUndefined()
    })

    it('lists no feature that only another feature’s clone still holds', async () => {
      const root = project()
      const records = adapterOn(root)
      await records.append(featureOwner, { line: result(1) })
      await records.settled()
      await records.append({ feature: other }, { line: result(1) })
      await records.settled()
      await records.clear(feature)
      await records.settled()

      expect(await records.features()).toEqual([other])
    })

    it('fails with a RecordError, never with no record, when the remote cannot be reached', async () => {
      const root = project()
      const records = adapterOn(root)
      await records.append(first, { line: result(1) })
      await records.settled()
      git(root, 'remote', 'set-url', 'origin', join(root, 'nowhere.git'))

      await expect(records.features()).rejects.toBeInstanceOf(RecordError)
      await expect(records.read(first)).rejects.toBeInstanceOf(RecordError)
    })
  })

  it('removes the feature’s records in one commit and pushes it', async () => {
    const root = project()
    const records = adapterOn(root)
    await records.append(first, { line: result(1) })
    await records.append({ feature: other }, { line: result(1) })
    await records.settled()
    const before = Number(git(originOf(root), 'rev-list', '--count', BRANCH))

    await records.clear(feature)

    expect(tree(root)).toEqual(['docs/features/invoices/.pipeline/feature/log.jsonl'])
    expect(Number(git(originOf(root), 'rev-list', '--count', BRANCH))).toBe(before + 1)
    expect(git(originOf(root), 'log', '--format=%s', BRANCH).split('\n')[0]).toBe(
      'chore(pipeline): clear the records of demo',
    )
    expect(await records.read(first)).toBeUndefined()
  })

  it('commits nothing when it clears a feature that has no records', async () => {
    const root = project()
    const records = adapterOn(root)
    await records.append({ feature: other }, { line: result(1) })
    await records.settled()
    const before = git(originOf(root), 'rev-list', '--count', BRANCH)

    await records.clear(FeatureName.parse('nothing'))
    await records.settled()

    expect(git(originOf(root), 'rev-list', '--count', BRANCH)).toBe(before)
  })

  it.each([
    ['an empty log', () => ''],
    ['the committed log', (root: string) => logOnRemote(root, first)],
  ])('keeps every committed line and the new one when the files carry %s', async (_, carried) => {
    const root = project()
    const records = adapterOn(root)
    await records.append(first, { line: result(1) })
    await records.settled()

    await records.append(first, {
      line: result(2),
      files: filesOf({ 'docs/features/demo/.pipeline/01/log.jsonl': carried(root) }),
    })
    await records.settled()

    expect(attemptsOf(logOnRemote(root, first))).toEqual([1, 2])
  })

  it('writes on the records of a remote that already holds them, with one root commit', async () => {
    const root = project()
    const mine = adapterOn(root)
    await mine.append(first, { line: result(1) })
    await mine.settled()
    const elsewhere = project()
    git(elsewhere, 'remote', 'set-url', 'origin', originOf(root))
    const theirs = adapterOn(elsewhere)

    await theirs.append(first, { line: result(2) })
    await theirs.settled()

    expect(git(originOf(root), 'rev-list', '--max-parents=0', BRANCH).split('\n')).toHaveLength(1)
    expect(logOnRemote(root, first).trim().split('\n')).toHaveLength(2)
  })

  it('brings its clone up to the remote’s records before it writes, so that it keeps the lines of another machine', async () => {
    const root = project()
    const elsewhere = project()
    git(elsewhere, 'remote', 'set-url', 'origin', originOf(root))
    const mine = adapterOn(root)
    await mine.append(first, { line: result(1) })
    await mine.settled()
    const theirs = adapterOn(elsewhere)
    await theirs.append(first, { line: result(2) })
    await theirs.settled()

    const resumed = adapterOn(root)
    await resumed.append(first, { line: result(3) })
    await resumed.settled()

    expect(
      logOnRemote(root, first)
        .trim()
        .split('\n')
        .map((text) => JSON.parse(text).attempt),
    ).toEqual([1, 2, 3])
  })

  it('gives up with the count of rounds when the branch keeps moving', async () => {
    const root = project()
    const records = adapterOn(root)
    await records.append(first, { line: result(1) })
    await records.settled()
    const hook = join(originOf(root), 'hooks/pre-receive')
    writeFileSync(hook, '#!/bin/sh\necho "! [rejected] (fetch first)" >&2\nexit 1\n')
    chmodSync(hook, 0o755)

    await records.append(first, { line: result(2) })

    await expect(records.settled()).rejects.toThrow(/moved 5 times while pushing/)
  })

  it('reads a code working copy’s project with only a fetch and a show, never a clone', async () => {
    const root = project()
    const records = adapterOn(root)
    await records.append(first, { line: result(1) })
    await records.settled()
    const workspace = project()
    git(workspace, 'remote', 'set-url', 'origin', originOf(root))

    const reads = createBranchRecordReads(
      { branch: BRANCH },
      { root: workspace, scratch: 'tmp/factory', features: 'docs/features' },
    )

    expect((await reads.read(first))?.trim().split('\n')).toHaveLength(1)
    expect(existsSync(join(workspace, 'tmp/factory/records'))).toBe(false)
  })

  it('reads the lines this machine has not pushed yet, for a command other than the run', async () => {
    const root = project()
    const records = adapterOn(root)
    await records.append(first, { line: result(1) })
    await records.settled()
    rejectPushes(root)
    await records.append(first, { line: result(2) })
    await records.settled().catch(() => undefined)

    const reads = createBranchRecordReads(
      { branch: BRANCH },
      { root, scratch: 'tmp/factory', features: 'docs/features' },
    )

    expect(logOnRemote(root, first).trim().split('\n')).toHaveLength(1)
    expect((await reads.read(first))?.trim().split('\n')).toHaveLength(2)
  })
})
