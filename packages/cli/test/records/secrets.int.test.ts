import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ActorId } from '@bernard/contracts/actor-id'
import { FeatureName } from '@bernard/contracts/ids'
import type { RecordLine } from '@bernard/orchestrator/record/layout'
import { id } from '@bernard/testing/ids'
import { describe, expect, it, vi } from 'vitest'
import { createBranchRecords } from '#cli/adapters/git/records.ts'
import { createSecrets } from '#cli/secrets.ts'
import { AWS_KEY, GITHUB_SECRET, SECRET } from '#cli-test/helpers/fakes/secrets.ts'
import { git } from '#cli-test/helpers/machine/git.ts'
import { project } from '#cli-test/helpers/projects/local-project.ts'
import { filesOf } from '#cli-test/helpers/records/record-files.ts'
import { resultLine } from '#cli-test/helpers/suites/secrets-fixtures.ts'

const BRANCH = 'bernard/records'
const actorId = ActorId.forTicket(FeatureName.parse('demo'), id.FIRST_TICKET)
const DIR = 'docs/features/demo/.pipeline/01/implement-1'

function adapterOn(root: string, onFatal: (error: Error) => void) {
  return createBranchRecords(
    { branch: BRANCH },
    {
      root,
      scratch: 'tmp/factory',
      features: 'docs/features',
      secrets: createSecrets([{ name: 'DEMO_SECRET', value: SECRET }]),
      env: {},
      onFatal,
    },
  )
}

const remoteOf = (root: string) => git(root, 'remote', 'get-url', 'origin')

describe('the secrets of the records on a branch', () => {
  it('replaces the secrets of a line, of both kinds, with their markers', async () => {
    const root = project()
    const records = adapterOn(root, () => {})
    const line: RecordLine = {
      ...resultLine,
      outcome: { result: 'failed', decisions: [], error: `${SECRET} ${GITHUB_SECRET}` },
    }

    await records.append(actorId, { line })
    await records.settled()

    const log = git(remoteOf(root), 'show', `${BRANCH}:docs/features/demo/.pipeline/01/log.jsonl`)
    expect(log).toContain('[REDACTED:DEMO_SECRET]')
    expect(log).toContain('[REDACTED:github-key]')
    expect(log).not.toContain(SECRET)
    expect(log).not.toContain(GITHUB_SECRET)
  })

  /**
   * The files hold `content` in a file of the attempt: the record is refused, naming the file and the rule, and
   * nothing is committed or pushed.
   */
  const refuses = async ({
    name,
    content,
    rule = 'aws-access-key',
    extra = {},
    color = false,
  }: {
    name: string
    content: string | Buffer
    rule?: string
    extra?: Record<string, string>
    color?: boolean
  }) => {
    const root = project()
    const onFatal = vi.fn()
    const records = adapterOn(root, onFatal)
    await records.append(actorId, { line: resultLine })
    await records.settled()
    const before = git(remoteOf(root), 'rev-parse', BRANCH)
    if (color) {
      const clone = join(root, 'tmp/factory/records/demo')
      git(clone, 'config', 'color.ui', 'always')
      git(clone, 'config', 'color.diff', 'always')
    }

    const files = filesOf({
      ...Object.fromEntries(Object.entries(extra).map(([other, text]) => [`${DIR}/${other}`, text])),
      [`${DIR}/${name}`]: content,
    })
    const failure = await records
      .append(actorId, { line: { ...resultLine, attempt: 2 }, files })
      .catch((error: Error) => error)
    await records.settled()

    expect(failure).toBeInstanceOf(Error)
    const message = failure instanceof Error ? failure.message : ''
    expect(message).toContain(rule)
    expect(onFatal).toHaveBeenCalledWith(failure)
    expect(git(remoteOf(root), 'rev-parse', BRANCH)).toBe(before)
    return message
  }

  it.each([
    { title: 'an AWS key', name: `${AWS_KEY}.txt`, rule: 'aws-access-key', value: AWS_KEY },
    { title: 'an AWS key on its second line', name: `notes\n${AWS_KEY}.txt`, rule: 'aws-access-key', value: AWS_KEY },
    { title: 'a declared value', name: `${SECRET}.txt`, rule: 'DEMO_SECRET', value: SECRET },
  ])('refuses a file name that holds $title, without naming the file', async ({ name, rule, value }) => {
    const message = await refuses({ name, content: 'nothing\n', rule })
    expect(message).toContain('[file name]')
    expect(message).not.toContain(value)
  })

  it('refuses the value of a declared env var in a file, naming the env var, never the value', async () => {
    const message = await refuses({ name: 'notes.txt', content: `the key is ${SECRET}\n`, rule: 'DEMO_SECRET' })
    expect(message).toContain('implement-1/notes.txt')
    expect(message).not.toContain(SECRET)
  })

  it('refuses a file git takes for binary, as it does a text file', async () => {
    expect(
      await refuses({ name: 'dump.bin', content: Buffer.concat([Buffer.from([0]), Buffer.from(`${AWS_KEY}\n`)]) }),
    ).toContain('implement-1/dump.bin')
  })

  it('refuses a file whose diff is switched off by a .gitattributes', async () => {
    expect(
      await refuses({ name: 'notes.txt', content: `${AWS_KEY}\n`, extra: { '.gitattributes': '* -diff\n' } }),
    ).toContain('implement-1/notes.txt')
  })

  it('refuses a secret written before a line that looks like a diff header', async () => {
    expect(await refuses({ name: 'notes.txt', content: `${AWS_KEY}\n++ b/notes.txt\n` })).toContain(
      'implement-1/notes.txt',
    )
  })

  it('refuses a secret in a file while git colors its diffs', async () => {
    await refuses({ name: 'notes.txt', content: `${AWS_KEY}\n`, color: true })
  })

  it('scans only the lines an attempt adds: a secret an older commit holds does not block it', async () => {
    const root = project()
    const records = adapterOn(root, () => {})
    await records.append(actorId, { line: resultLine })
    await records.settled()
    const file = `${DIR}/notes.txt`
    const clone = `${root}/tmp/factory/records/demo`
    writeFileSync(join(clone, 'older.txt'), `the key is ${AWS_KEY}\n`)
    git(clone, 'add', 'older.txt')
    git(clone, 'commit', '-q', '-m', 'an older version missed it')

    await records.append(actorId, { line: { ...resultLine, attempt: 2 }, files: filesOf({ [file]: 'a clean line\n' }) })
    await records.settled()

    expect(git(remoteOf(root), 'show', `${BRANCH}:${file}`)).toBe('a clean line')
    expect(git(remoteOf(root), 'log', '-1', '--format=%s', BRANCH)).toContain('implement #2')
  })
})
