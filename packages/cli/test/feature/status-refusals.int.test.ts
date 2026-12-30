import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { recordLog } from '@bernard/orchestrator/record/layout'
import { id } from '@bernard/testing/ids'
import { describe, expect, it } from 'vitest'
import { NoRecordError, ReplayError } from '#cli/records/records.ts'
import { featureStatus } from '#cli/status.ts'
import { git } from '#cli-test/helpers/machine/git.ts'
import { project } from '#cli-test/helpers/projects/status-project.ts'
import { branchRecordReads } from '#cli-test/helpers/records/branch-records.ts'
import { commitRecordsOnRemote, recordFile } from '#cli-test/helpers/records/records-on-remote.ts'

describe.concurrent('a feature whose status cannot be read', () => {
  it('refuses a feature whose records do not replay, and says which record is left over', async () => {
    const cwd = await project({ invoices: '2026-10-20T10:00:00.000Z' })
    const log = recordLog('docs/features', { feature: id.FEATURE, ticket: id.FIRST_TICKET })
    const extra = { kind: 'result', step: 'validate', attempt: 1, outcome: { result: 'passed', decisions: [] } }
    commitRecordsOnRemote(cwd, {
      files: { [log]: `${recordFile(cwd, log)}\n${JSON.stringify(extra)}\n` },
      message: 'a line no machine replays',
    })

    const refused = featureStatus({ cwd, feature: id.FEATURE, createRecordReads: branchRecordReads, env: {} })
    await expect(refused).rejects.toBeInstanceOf(ReplayError)
    await expect(refused).rejects.toThrow(
      'the records of feature invoices do not replay: records not replayed to the end: 01',
    )
  })

  it('refuses a feature whose record holds a step again after its result, and names the line to remove where', async () => {
    const cwd = await project({ invoices: '2026-10-20T10:00:00.000Z' })
    const log = recordLog('docs/features', { feature: id.FEATURE, ticket: id.FIRST_TICKET })
    const [first = '', ...rest] = (recordFile(cwd, log) ?? '').split('\n')
    const crash = { kind: 'crash', step: 'implement', attempt: 1, error: 'the run stopped while the step ran' }
    commitRecordsOnRemote(cwd, {
      files: { [log]: `${[first, JSON.stringify(crash), ...rest].join('\n')}\n` },
      message: 'a crash recorded after its result',
    })

    const refused = featureStatus({ cwd, feature: id.FEATURE, createRecordReads: branchRecordReads, env: {} })
    await expect(refused).rejects.toBeInstanceOf(ReplayError)
    await expect(refused).rejects.toThrow(
      `its line 1 already holds the result of implement #1: a resume that had not read line 1 ran the step again. Remove line 1 of ${log} on origin/bernard/records, push, then \`bernard resume invoices\` carries the run on`,
    )
  })

  it.each([
    { given: 'with a remote', detach: () => {}, save: 'commit, rebase on the remote and push' },
    {
      given: 'with no remote',
      detach: (dir: string) => git(dir, 'remote', 'remove', 'origin'),
      save: 'commit',
    },
  ])('names the clone of this machine when the line to remove is only there, $given', async ({ detach, save }) => {
    const cwd = await project({ invoices: '2026-10-20T10:00:00.000Z' })
    const log = recordLog('docs/features', { feature: id.FEATURE, ticket: id.FIRST_TICKET })
    const [first = '', ...rest] = (recordFile(cwd, log) ?? '').split('\n')
    const crash = { kind: 'crash', step: 'implement', attempt: 1, error: 'the run stopped while the step ran' }
    commitRecordsOnRemote(cwd, { files: { [log]: `${first}\n` }, message: 'the lines pushed so far' })
    const clone = join(cwd, 'tmp/factory/records', id.FEATURE)
    git(cwd, 'clone', '-q', '-b', 'bernard/records', git(cwd, 'remote', 'get-url', 'origin'), clone)
    writeFileSync(join(clone, log), `${[first, JSON.stringify(crash), ...rest].join('\n')}\n`)
    git(clone, '-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '-qam', 'lines not pushed')
    detach(clone)
    detach(cwd)

    const refused = featureStatus({ cwd, feature: id.FEATURE, createRecordReads: branchRecordReads, env: {} })
    await expect(refused).rejects.toThrow(
      `Remove line 1 of ${log} in ${clone}, ${save}, then \`bernard resume invoices\` carries the run on`,
    )
  })

  it('refuses a feature whose records cannot be fetched, not as one that has no record', async () => {
    const cwd = await project({})
    git(cwd, 'remote', 'set-url', 'origin', join(cwd, 'no-such-remote.git'))

    const refused = featureStatus({ cwd, feature: id.FEATURE, createRecordReads: branchRecordReads, env: {} })
    await expect(refused).rejects.toThrow("the records cannot be fetched from the project's remote `origin`")
    await expect(refused).rejects.not.toBeInstanceOf(NoRecordError)
  })
})

describe.concurrent('a feature whose records another process fetches at the same moment', () => {
  it('is read once the other fetch lets go of the ref', async () => {
    const cwd = await project({ invoices: '2026-10-20T10:00:00.000Z' })
    git(cwd, 'update-ref', '-d', 'refs/remotes/origin/bernard/records')
    const dir = join(cwd, '.git/refs/remotes/origin/bernard')
    mkdirSync(dir, { recursive: true })
    const lock = join(dir, 'records.lock')
    const uploadPack = join(cwd, '.git/upload-pack.sh')
    writeFileSync(
      uploadPack,
      `#!/bin/sh\nif [ -e "${lock}" ]; then rm "${lock}"; echo freed >> "${uploadPack}.log"; else : > "${lock}"; fi\nexec git-upload-pack "$@"\n`,
      { mode: 0o755 },
    )
    git(cwd, 'config', 'remote.origin.uploadpack', uploadPack)

    const status = await featureStatus({ cwd, feature: id.FEATURE, createRecordReads: branchRecordReads, env: {} })

    expect(status.view.feature).toBe(id.FEATURE)
    expect(readFileSync(`${uploadPack}.log`, 'utf8')).toBe('freed\n')
  })
})
