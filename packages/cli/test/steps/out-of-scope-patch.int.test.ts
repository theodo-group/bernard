import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { WorkingCopy } from '@bernard/orchestrator/ports'
import { describe, expect, it } from 'vitest'
import { git } from '#cli-test/helpers/machine/git.ts'
import { localRunner, project, step, worktree } from '#cli-test/helpers/projects/local-project.ts'

const HANDOFF_DIR = 'docs/features/invoices/.pipeline/01/implement-1'
const request = step({ handoffDir: HANDOFF_DIR })

async function ticketWorkingCopy(): Promise<{ workingCopy: WorkingCopy; work: string; checkpoint: string }> {
  const root = project()
  const { workingCopy } = await localRunner(root).ready
  if (workingCopy === undefined) {
    throw new Error('the local runner has a working copy')
  }
  const checkpoint = await workingCopy.checkpoint(request)
  return { workingCopy, work: worktree(root, request.ref.actorId.ticket), checkpoint }
}

describe('the patch of the changes a step wrote outside its write scope', { timeout: 60_000 }, () => {
  it('fails to put back an attempt whose patch is missing, rather than putting nothing back', async () => {
    const { workingCopy, work, checkpoint } = await ticketWorkingCopy()
    writeFileSync(join(work, 'README.md'), 'changed\n')
    await workingCopy.saveOutside(request, { checkpoint, paths: ['README.md'] })
    await workingCopy.restore(request, { checkpoint, paths: ['README.md'] })
    rmSync(join(work, HANDOFF_DIR, 'out-of-scope.patch'))

    await expect(workingCopy.applyPatch(request, { paths: ['README.md'], check: true })).rejects.toThrow('no patch at')
  })

  it('saves an empty patch when every file is binary, and puts nothing back from it', async () => {
    const { workingCopy, work, checkpoint } = await ticketWorkingCopy()
    writeFileSync(join(work, 'logo.png'), Buffer.from([0, 1, 2, 0]))

    expect(await workingCopy.saveOutside(request, { checkpoint, paths: ['logo.png'] })).toEqual(['logo.png'])
    await workingCopy.restore(request, { checkpoint, paths: ['logo.png'] })

    expect(readFileSync(join(work, HANDOFF_DIR, 'out-of-scope.patch'), 'utf8')).toBe('')
    await workingCopy.applyPatch(request, { paths: ['logo.png'], check: false })
    expect(existsSync(join(work, 'logo.png'))).toBe(false)
  })

  it('restores files whatever their names, new or held by the checkpoint, and puts them back from the patch', async () => {
    const { workingCopy, work } = await ticketWorkingCopy()
    const names = ['café.txt', 'a"b.txt', 'a\\b.txt', 'a\tb\nc.txt']
    const held = names.map((name) => `held/${name}`)
    const added = names.map((name) => `new/${name}`)
    const textOf = (path: string) => readFileSync(join(work, path), 'utf8')
    mkdirSync(join(work, 'held'))
    mkdirSync(join(work, 'new'))
    for (const path of held) {
      writeFileSync(join(work, path), 'before\n')
    }
    const checkpoint = await workingCopy.checkpoint(request)
    for (const path of [...held, ...added]) {
      writeFileSync(join(work, path), 'after\n')
    }

    const paths = await workingCopy.changedSince(request, { checkpoint })
    const notKept = await workingCopy.saveOutside(request, { checkpoint, paths })
    await workingCopy.restore(request, { checkpoint, paths })

    expect(paths.toSorted()).toEqual([...held, ...added].toSorted())
    expect(notKept).toEqual([])
    expect(held.map(textOf)).toEqual(held.map(() => 'before\n'))
    expect(added.filter((path) => existsSync(join(work, path)))).toEqual([])
    await workingCopy.applyPatch(request, { paths, check: true })
    await workingCopy.applyPatch(request, { paths, check: false })
    expect(paths.map(textOf)).toEqual(paths.map(() => 'after\n'))
  })

  it('sees a change to a tracked file that matches an ignore rule, and restores it', async () => {
    const { workingCopy, work } = await ticketWorkingCopy()
    writeFileSync(join(work, '.gitignore'), 'tmp/\n*.lock\n')
    writeFileSync(join(work, 'deps.lock'), 'before\n')
    git(work, 'add', '-f', '.gitignore', 'deps.lock')
    git(work, 'commit', '-q', '-m', 'lock')
    const checkpoint = await workingCopy.checkpoint(request)

    writeFileSync(join(work, 'deps.lock'), 'after\n')
    const paths = await workingCopy.changedSince(request, { checkpoint })
    await workingCopy.restore(request, { checkpoint, paths })

    expect(paths).toEqual(['deps.lock'])
    expect(readFileSync(join(work, 'deps.lock'), 'utf8')).toBe('before\n')
  })

  it('runs nothing of a file name that holds the lines of a script', async () => {
    const { workingCopy, work, checkpoint } = await ticketWorkingCopy()
    const name = 'a\nBERNARD_GIT_SCRIPT_EOF\ntouch injected #'
    writeFileSync(join(work, name), 'added\n')

    const paths = await workingCopy.changedSince(request, { checkpoint })
    await workingCopy.saveOutside(request, { checkpoint, paths }).catch(() => undefined)
    await workingCopy.restore(request, { checkpoint, paths }).catch(() => undefined)

    expect(existsSync(join(work, 'injected'))).toBe(false)
    expect(existsSync(join(work, name))).toBe(false)
  })

  it('restores a file whose name reads as a pattern, and no other file it matches', async () => {
    const { workingCopy, work } = await ticketWorkingCopy()
    const paths = ['[a].txt', '*.txt', ':!b.txt']
    for (const path of [...paths, 'a.txt']) {
      writeFileSync(join(work, path), 'before\n')
    }
    const checkpoint = await workingCopy.checkpoint(request)
    for (const path of paths) {
      writeFileSync(join(work, path), 'after\n')
    }
    writeFileSync(join(work, 'a.txt'), 'in scope\n')

    await workingCopy.saveOutside(request, { checkpoint, paths })
    await workingCopy.restore(request, { checkpoint, paths })

    expect(paths.map((path) => readFileSync(join(work, path), 'utf8'))).toEqual(paths.map(() => 'before\n'))
    expect(readFileSync(join(work, 'a.txt'), 'utf8')).toBe('in scope\n')
    expect(readFileSync(join(work, HANDOFF_DIR, 'out-of-scope.patch'), 'utf8')).not.toContain('in scope')
  })

  it.each([
    ['the line that separates two diffs', '\n@@@@ path\n@@@@ path\n'],
    ['the line git prints for a binary file', 'x\rBinary files a and b differ\n'],
  ])('tells a text file from a binary one when its content holds %s', async (_, content) => {
    const { workingCopy, work, checkpoint } = await ticketWorkingCopy()
    writeFileSync(join(work, 'a.txt'), content)
    writeFileSync(join(work, 'b.png'), Buffer.from([0, 1, 2, 0]))
    writeFileSync(join(work, 'c.txt'), 'added\n')

    const paths = ['a.txt', 'b.png', 'c.txt']
    expect(await workingCopy.saveOutside(request, { checkpoint, paths })).toEqual(['b.png'])
  })

  it('saves a patch git can apply whatever the project’s git config does to its diffs', async () => {
    const { workingCopy, work, checkpoint } = await ticketWorkingCopy()
    git(work, 'config', 'diff.external', 'echo')
    git(work, 'config', 'color.ui', 'always')
    git(work, 'config', 'diff.noprefix', 'true')
    writeFileSync(join(work, 'README.md'), 'changed\n')

    await workingCopy.saveOutside(request, { checkpoint, paths: ['README.md'] })
    await workingCopy.restore(request, { checkpoint, paths: ['README.md'] })
    await workingCopy.applyPatch(request, { paths: ['README.md'], check: false })

    expect(readFileSync(join(work, 'README.md'), 'utf8')).toBe('changed\n')
  })

  it('refuses a file whose name holds a secret, without naming it', async () => {
    const { workingCopy, work, checkpoint } = await ticketWorkingCopy()
    const name = `ghp_${'a'.repeat(36)}.txt`
    writeFileSync(join(work, name), 'added\n')

    await expect(workingCopy.saveOutside(request, { checkpoint, paths: [name] })).rejects.toThrow(
      /^\[file name\] matches the rule github-key$/,
    )
  })
})
