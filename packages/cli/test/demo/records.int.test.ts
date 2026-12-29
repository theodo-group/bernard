import { spawnSync } from 'node:child_process'
import { chmodSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { tempFolder } from '@bernard/testing/temp-folder'
import { describe, expect, it } from 'vitest'
import { git } from '#cli-test/helpers/machine/git.ts'
import { testEnv } from '#cli-test/helpers/machine/test-env.ts'
import { cliProject } from '#cli-test/helpers/projects/cli-project.ts'
import { otherCheckout, remoteOf } from '#cli-test/helpers/projects/local-project.ts'
import { commitRecordsOnRemote } from '#cli-test/helpers/records/records-on-remote.ts'

const CHECK = join(import.meta.dirname, '../../../../demo/scripts/checks/check-records.sh')

const OVERLAY = {
  config: `export default {
  harness: 'claude-code',
  project: { name: 'Acme' },
  adapters: { forge: { type: 'github' }, runner: { type: 'local' } },
  defaultPipeline: 'main',
}
`,
  pipelines: `export default { pipelines: {
  main: {
    upstream: { start: 'plan', steps: { plan: { prompt: 'plan', onPass: 'tickets' }, tickets: { prompt: 'tickets', onPass: 'DELIVER' } } },
    downstream: { start: 'report', steps: { report: { prompt: 'report', onPass: 'DONE' } } }, delivery: { graphs: { ticket: { start: 'build', steps: { build: { prompt: 'build', onPass: 'review' }, review: { gate: true, onPass: 'ticket-report' }, 'ticket-report': { segment: 'ticket-report', exits: { reported: 'DONE' } } } } } },
  },
} }
`,
}

const check = (remote: string) => spawnSync(CHECK, [remote], { encoding: 'utf8' })

type Collections = { records: number; record_files: string[] }

const fakeDocker = (collections: Collections, { failFiles = false }: { failFiles?: boolean } = {}) => {
  const dir = tempFolder('fake-docker-')
  const script = join(dir, 'docker')
  const target = `*"exec bernard-demo-mongo mongosh "*"getSiblingDB('bernard')"*`
  writeFileSync(
    script,
    `#!/usr/bin/env bash
case "$*" in
  ${target}"print(d.records.countDocuments())"*) echo ${collections.records} ;;
  ${target}"print(d.record_files.countDocuments())"*) ${failFiles ? 'exit 1' : `echo ${collections.record_files.length}`} ;;
  ${target}"d.record_files.find()"*) printf '%s\\n' ${collections.record_files.map((path) => `'${path}'`).join(' ')} ;;
  *) exit 1 ;;
esac
`,
  )
  chmodSync(script, 0o755)
  return dir
}

const checkMongodb = (
  remote: string,
  {
    collections,
    onTestFinished,
    args = ['--mongodb', 'bernard-demo-mongo', 'bernard'],
    failFiles = false,
  }: { collections: Collections; onTestFinished: (cleanup: () => void) => void; args?: string[]; failFiles?: boolean },
) => {
  const dir = fakeDocker(collections, { failFiles })
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }))
  return spawnSync(CHECK, [remote, ...args], { encoding: 'utf8', env: testEnv({ fakes: [dir] }) })
}

const pushRecord = (cwd: string, { branch, cutFrom, paths }: { branch: string; cutFrom?: string; paths: string[] }) => {
  const other = otherCheckout(cwd)
  git(other, 'checkout', '-q', ...(cutFrom === undefined ? [branch] : ['-b', branch, `origin/${cutFrom}`]))
  for (const path of paths) {
    mkdirSync(dirname(join(other, path)), { recursive: true })
    writeFileSync(join(other, path), 'x\n')
  }
  git(other, 'add', '-f', '-A')
  git(other, 'commit', '-q', '-m', `a record on ${branch}`)
  git(other, 'push', '-q', 'origin', branch)
}

describe('demo/scripts/checks/check-records.sh', { timeout: 120_000 }, () => {
  it('exits 0 on a run whose records are on bernard/records and none on a code branch', async ({ onTestFinished }) => {
    const project = cliProject(OVERLAY, onTestFinished)
    project.claude.answerTickets({ id: '01' })
    expect((await project.bernard(['run', 'invoices', '--foreground'])).status).toBe(1)
    const remote = remoteOf(project.cwd).trim()
    expect(git(remote, 'for-each-ref', '--format=%(refname:short)', 'refs/heads/feat').trim()).not.toBe('')

    const clean = check(remote)
    expect(clean.status, clean.stdout + clean.stderr).toBe(0)
    expect(clean.stdout).toContain('docs/features/invoices/.pipeline/feature/log.jsonl')
    expect(clean.stdout).toContain('docs/features/invoices/.pipeline/01/log.jsonl')
  })

  it('exits non-zero once a feat branch holds a .pipeline path', async ({ onTestFinished }) => {
    const project = cliProject(OVERLAY, onTestFinished)
    project.claude.answerTickets({ id: '01' })
    expect((await project.bernard(['run', 'invoices', '--foreground'])).status).toBe(1)
    const remote = remoteOf(project.cwd).trim()
    const featureBranch =
      git(remote, 'for-each-ref', '--format=%(refname:short)', 'refs/heads/feat').trim().split('\n')[0] ?? ''
    pushRecord(project.cwd, { branch: featureBranch, paths: ['docs/features/invoices/.pipeline/feature/log.jsonl'] })

    const dirty = check(remote)
    expect(dirty.status, dirty.stdout + dirty.stderr).not.toBe(0)
    expect(dirty.stderr).toContain(`FAIL: ${featureBranch} holds a .pipeline path`)
  })

  it('exits non-zero once a feat branch holds a .pipeline path among more paths than one pipe write', async ({
    onTestFinished,
  }) => {
    const project = cliProject(OVERLAY, onTestFinished)
    project.claude.answerTickets({ id: '01' })
    expect((await project.bernard(['run', 'invoices', '--foreground'])).status).toBe(1)
    const remote = remoteOf(project.cwd).trim()
    const featureBranch =
      git(remote, 'for-each-ref', '--format=%(refname:short)', 'refs/heads/feat').trim().split('\n')[0] ?? ''
    const code = Array.from({ length: 6000 }, (_, at) => `src/generated/module-${String(at).padStart(5, '0')}.ts`)
    pushRecord(project.cwd, {
      branch: featureBranch,
      paths: ['docs/features/invoices/.pipeline/feature/log.jsonl', ...code],
    })

    const dirty = check(remote)
    expect(dirty.status, dirty.stdout + dirty.stderr).not.toBe(0)
    expect(dirty.stderr).toContain(`FAIL: ${featureBranch} holds a .pipeline path`)
  })

  it('exits non-zero once a ticket branch holds a .pipeline path', async ({ onTestFinished }) => {
    const project = cliProject(OVERLAY, onTestFinished)
    project.claude.answerTickets({ id: '01' })
    expect((await project.bernard(['run', 'invoices', '--foreground'])).status).toBe(1)
    const remote = remoteOf(project.cwd).trim()
    const clean = check(remote)
    expect(clean.status, clean.stdout + clean.stderr).toBe(0)

    const featureBranch =
      git(remote, 'for-each-ref', '--format=%(refname:short)', 'refs/heads/feat').trim().split('\n')[0] ?? ''
    pushRecord(project.cwd, {
      branch: 'ticket/invoices-01',
      cutFrom: featureBranch,
      paths: ['docs/features/invoices/.pipeline/01/log.jsonl'],
    })

    const dirty = check(remote)
    expect(dirty.status, dirty.stdout + dirty.stderr).not.toBe(0)
    expect(dirty.stderr).toContain('FAIL: ticket/invoices-01 holds a .pipeline path')
  })

  it('exits non-zero when the remote has no records branch', async ({ onTestFinished }) => {
    const project = cliProject(OVERLAY, onTestFinished)
    const remote = remoteOf(project.cwd).trim()

    const result = check(remote)
    expect(result.error).toBeUndefined()
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('FAIL: no bernard/records branch')
  })

  it('exits non-zero when the records branch holds no record', async ({ onTestFinished }) => {
    const project = cliProject(OVERLAY, onTestFinished)
    const remote = remoteOf(project.cwd).trim()
    commitRecordsOnRemote(project.cwd, { files: { 'notes.txt': 'x\n' }, message: 'no record' })

    const result = check(remote)
    expect(result.error).toBeUndefined()
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('FAIL: bernard/records holds no record')
  })

  describe('with --mongodb', () => {
    const populated = {
      records: 3,
      record_files: ['docs/features/invoices/.pipeline/01/implement-1/handoff.json'],
    }

    it('exits 0 and lists the stored files when the collections hold records and no code branch a .pipeline path', async ({
      onTestFinished,
    }) => {
      const project = cliProject(OVERLAY, onTestFinished)
      project.claude.answerTickets({ id: '01' })
      expect((await project.bernard(['run', 'invoices', '--foreground'])).status).toBe(1)

      const clean = checkMongodb(remoteOf(project.cwd).trim(), { collections: populated, onTestFinished })
      expect(clean.status, clean.stdout + clean.stderr).toBe(0)
      expect(clean.stdout).toContain('records: 3 lines, record_files: 1 files')
      expect(clean.stdout).toContain('docs/features/invoices/.pipeline/01/implement-1/handoff.json')
      expect(clean.stdout).toMatch(/feat\/.*: code only/)
    })

    it('exits non-zero once a feat branch holds a .pipeline path, the collections holding records', async ({
      onTestFinished,
    }) => {
      const project = cliProject(OVERLAY, onTestFinished)
      project.claude.answerTickets({ id: '01' })
      expect((await project.bernard(['run', 'invoices', '--foreground'])).status).toBe(1)
      const remote = remoteOf(project.cwd).trim()
      const featureBranch =
        git(remote, 'for-each-ref', '--format=%(refname:short)', 'refs/heads/feat').trim().split('\n')[0] ?? ''
      pushRecord(project.cwd, { branch: featureBranch, paths: ['docs/features/invoices/.pipeline/feature/log.jsonl'] })

      const dirty = checkMongodb(remote, { collections: populated, onTestFinished })
      expect(dirty.status, dirty.stdout + dirty.stderr).not.toBe(0)
      expect(dirty.stderr).toContain(`FAIL: ${featureBranch} holds a .pipeline path`)
    })

    it('exits non-zero when the records collection is empty', async ({ onTestFinished }) => {
      const project = cliProject(OVERLAY, onTestFinished)

      const result = checkMongodb(remoteOf(project.cwd).trim(), {
        collections: { ...populated, records: 0 },
        onTestFinished,
      })
      expect(result.status).toBe(1)
      expect(result.stderr).toContain('FAIL: the records collection is empty')
    })

    it('exits non-zero when the record_files collection is empty', async ({ onTestFinished }) => {
      const project = cliProject(OVERLAY, onTestFinished)

      const result = checkMongodb(remoteOf(project.cwd).trim(), {
        collections: { ...populated, record_files: [] },
        onTestFinished,
      })
      expect(result.status).toBe(1)
      expect(result.stderr).toContain('FAIL: the record_files collection is empty')
    })

    it('exits non-zero when the container cannot be read', async ({ onTestFinished }) => {
      const project = cliProject(OVERLAY, onTestFinished)

      const result = checkMongodb(remoteOf(project.cwd).trim(), {
        collections: populated,
        onTestFinished,
        args: ['--mongodb', 'other-container', 'bernard'],
      })
      expect(result.status).toBe(1)
      expect(result.stderr).toContain('FAIL: cannot read the records of other-container')
    })

    it('exits non-zero when the database is not the one the records are in', async ({ onTestFinished }) => {
      const project = cliProject(OVERLAY, onTestFinished)

      const result = checkMongodb(remoteOf(project.cwd).trim(), {
        collections: populated,
        onTestFinished,
        args: ['--mongodb', 'bernard-demo-mongo', 'test'],
      })
      expect(result.status).toBe(1)
      expect(result.stderr).toContain('FAIL: cannot read the records of bernard-demo-mongo')
    })

    it('exits non-zero when the record_files collection cannot be read', async ({ onTestFinished }) => {
      const project = cliProject(OVERLAY, onTestFinished)

      const result = checkMongodb(remoteOf(project.cwd).trim(), {
        collections: populated,
        onTestFinished,
        failFiles: true,
      })
      expect(result.status).toBe(1)
      expect(result.stderr).toContain('FAIL: cannot read the records of bernard-demo-mongo')
    })

    it('exits 2 with the usage when --mongodb names no database', async ({ onTestFinished }) => {
      const project = cliProject(OVERLAY, onTestFinished)

      const result = checkMongodb(remoteOf(project.cwd).trim(), {
        collections: populated,
        onTestFinished,
        args: ['--mongodb', 'bernard-demo-mongo'],
      })
      expect(result.status).not.toBe(0)
      expect(result.stderr).toContain('usage: check-records.sh <remote git dir> [--mongodb <container> <database>]')
    })
  })

  it('exits 2 with the usage on an unknown option', async ({ onTestFinished }) => {
    const project = cliProject(OVERLAY, onTestFinished)

    const result = spawnSync(CHECK, [remoteOf(project.cwd).trim(), '--bogus'], { encoding: 'utf8' })
    expect(result.status).toBe(2)
    expect(result.stderr).toContain('usage: check-records.sh <remote git dir> [--mongodb <container> <database>]')
  })
})
