import { chmodSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ActorId } from '@bernard/contracts/actor-id'
import { FeatureName } from '@bernard/contracts/ids'
import type { RecordLine } from '@bernard/orchestrator/record/layout'
import { id } from '@bernard/testing/ids'
import { tempFolder } from '@bernard/testing/temp-folder'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createSecrets } from '#cli/secrets.ts'
import { git } from '#cli-test/helpers/machine/git.ts'
import { project } from '#cli-test/helpers/projects/local-project.ts'

const BRANCH = 'bernard/records'
const actorId = ActorId.forTicket(FeatureName.parse('demo'), id.FIRST_TICKET)
const retry: RecordLine = { kind: 'event', event: { type: 'retry' } }

/** A gpg that logs its calls, and signs with a dummy signature unless `fails`. */
function fakeGpg({ fails = false } = {}) {
  const dir = tempFolder('bernard-gpg-')
  const program = join(dir, 'gpg')
  const calls = join(dir, 'calls')
  const body = fails
    ? 'exit 1'
    : `cat >/dev/null\nprintf -- '-----BEGIN PGP SIGNATURE-----\\n\\nZmFrZQ==\\n-----END PGP SIGNATURE-----\\n'\necho '[GNUPG:] SIG_CREATED ' >&2`
  writeFileSync(program, `#!/bin/sh\necho "$@" >> ${calls}\n${body}\n`)
  chmodSync(program, 0o755)
  return { program, calls: () => (existsSync(calls) ? readFileSync(calls, 'utf8').trim().split('\n') : []) }
}

async function adapterOn(root: string) {
  const { createBranchRecords } = await import('#cli/adapters/git/records.ts')
  return createBranchRecords(
    { branch: BRANCH },
    { root, scratch: 'tmp/factory', features: 'docs/features', secrets: createSecrets([]), env: {}, onFatal: () => {} },
  )
}

const commitOf = (root: string) => git(git(root, 'remote', 'get-url', 'origin'), 'cat-file', '-p', BRANCH)

afterEach(() => {
  vi.unstubAllEnvs()
  vi.resetModules()
})

describe('the signature of a record commit', () => {
  it('signs the record commit when the checkout’s commit.gpgsign is true, once per record', async () => {
    const gpg = fakeGpg()
    const root = project()
    git(root, 'config', 'commit.gpgsign', 'true')
    git(root, 'config', 'gpg.program', gpg.program)
    const records = await adapterOn(root)

    await records.append(actorId, { line: retry })
    await records.settled()

    expect(gpg.calls()).toHaveLength(1)
    expect(commitOf(root)).toContain('gpgsig')
  })

  it('signs when commit.gpgsign is true in the global config only', async () => {
    const gpg = fakeGpg()
    const home = tempFolder('bernard-home-')
    writeFileSync(join(home, '.gitconfig'), `[commit]\n\tgpgsign = yes\n[gpg]\n\tprogram = ${gpg.program}\n`)
    const root = project()
    vi.stubEnv('HOME', home)
    vi.resetModules()
    const records = await adapterOn(root)

    await records.append(actorId, { line: retry })
    await records.settled()

    expect(gpg.calls()).toHaveLength(1)
    expect(commitOf(root)).toContain('gpgsig')
  })

  it('leaves the record commit unsigned without the setting', async () => {
    const gpg = fakeGpg()
    const root = project()
    git(root, 'config', 'gpg.program', gpg.program)
    const home = tempFolder('bernard-home-')
    vi.stubEnv('HOME', home)
    vi.resetModules()
    const records = await adapterOn(root)

    await records.append(actorId, { line: retry })
    await records.settled()

    expect(gpg.calls()).toEqual([])
    expect(commitOf(root)).not.toContain('gpgsig')
  })

  it('fails the record when signing fails, and commits nothing unsigned', async () => {
    const gpg = fakeGpg({ fails: true })
    const root = project()
    git(root, 'config', 'commit.gpgsign', 'true')
    git(root, 'config', 'gpg.program', gpg.program)
    const records = await adapterOn(root)

    await expect(records.append(actorId, { line: retry })).rejects.toThrow(/gpg failed to sign/)
    await records.settled()

    expect(gpg.calls()).toHaveLength(1)
    expect(git(git(root, 'remote', 'get-url', 'origin'), 'branch', '--list', BRANCH)).toBe('')
  })
})
